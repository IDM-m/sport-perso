"""Fabrique modeles/squelette.json : les os du personnage, pour le mettre en pose de façon naturelle.

Données MakeHuman (CC0) de l'extension MPFB : squelette « game_engine » et ses poids de peau.
- os : nom, parent, articulation de départ et d'arrivée ;
- articulations : chacune est une moyenne pondérée de sommets de la peau, pour suivre la silhouette
  quand elle grossit, maigrit ou prend du muscle ;
- peau : pour chaque sommet, les 4 os qui le portent le plus et leur poids.
Usage : python outils/exporter_squelette.py
"""
import base64, glob, gzip, json, os, sys
import numpy as np

candidats = glob.glob(os.path.expandvars(r"%APPDATA%/Blender Foundation/Blender/*/extensions/user_default/mpfb/data"))
DATA = sys.argv[1] if len(sys.argv) > 1 else max(candidats)
SORTIE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "modeles", "squelette.json")

# ---------- maillage (même lecture que exporter_corps.py) ----------
points, groupes, groupe = [], {}, None
for ligne in open(os.path.join(DATA, "3dobjs", "base.obj"), encoding="utf-8"):
    m = ligne.split()
    if not m:
        continue
    if m[0] == "v":
        points.append([float(x) for x in m[1:4]])
    elif m[0] == "g":
        groupe = m[1]
    elif m[0] == "f":
        groupes.setdefault(groupe, []).append([int(c.split("/")[0]) - 1 for c in m[1:]])
P = np.array(points)
GARDES = ["body", "helper-l-eye", "helper-r-eye"]
utiles = sorted({v for g in GARDES for f in groupes[g] for v in f})
nouveau = {v: i for i, v in enumerate(utiles)}
corps = sorted({v for f in groupes["body"] for v in f})


def cible(nom):
    d = np.zeros_like(P)
    with gzip.open(os.path.join(DATA, "targets", nom + ".target.gz"), "rt") as f:
        for ligne in f:
            m = ligne.split()
            if len(m) == 4 and not ligne.startswith("#"):
                d[int(m[0])] = [float(x) for x in m[1:]]
    return d


# Plusieurs silhouettes (sexes, poids, muscle) : les articulations y bougent avec la peau.
formes = []
for s in ("male", "female"):
    race = sum(cible(f"macrodetails/{r}-{s}-young") for r in ("african", "asian", "caucasian")) / 3
    for muscle in ("min", "average", "max"):
        for poids in ("min", "average", "max"):
            formes.append(P + race + cible(f"macrodetails/universal-{s}-young-{muscle}muscle-{poids}weight"))

# ---------- os ----------
rig = json.load(open(os.path.join(DATA, "rigs", "standard", "rig.game_engine.json")))
noms = [k for k in rig if k != "Root"]
articulations = []
os_ = []
for nom in noms:
    b = rig[nom]
    for bout in ("head", "tail"):
        if b[bout]["cube_name"] not in articulations:
            articulations.append(b[bout]["cube_name"])
for nom in noms:
    b = rig[nom]
    os_.append({"n": nom, "p": noms.index(b["parent"]) if b["parent"] in noms else -1,
                "h": articulations.index(b["head"]["cube_name"]), "t": articulations.index(b["tail"]["cube_name"])})
# Un parent avant ses enfants.
ordre, places = [], set()
while len(ordre) < len(os_):
    for i, o in enumerate(os_):
        if i not in places and (o["p"] < 0 or o["p"] in places):
            ordre.append(i); places.add(i)
renum = {ancien: neuf for neuf, ancien in enumerate(ordre)}
os_ = [dict(os_[i], p=renum.get(os_[i]["p"], -1)) for i in ordre]
noms = [o["n"] for o in os_]

# ---------- articulations : moyenne pondérée de sommets proches ----------
corps_np = np.array(corps)
regresseurs = []
for nom in articulations:
    cube = sorted({v for f in groupes[nom] for v in f})
    vrai = np.array([f[cube].mean(0) for f in formes])  # position dans chaque silhouette
    d = np.linalg.norm(P[corps_np] - P[cube].mean(0), axis=1)
    # Sommets tout autour de l'articulation (devant, derrière, côtés), choisis bien répartis.
    autour = corps_np[d < d.min() * 2.2 + 0.1]
    pris = [int(np.argmin(np.linalg.norm(P[autour] - P[cube].mean(0), axis=1)))]
    ecart = np.linalg.norm(P[autour] - P[autour[pris[0]]], axis=1)
    while len(pris) < min(64, len(autour)):
        pris.append(int(np.argmax(ecart)))
        ecart = np.minimum(ecart, np.linalg.norm(P[autour] - P[autour[pris[-1]]], axis=1))
    proches = autour[pris]
    # Moindres carrés : poids qui retrouvent l'articulation dans toutes les silhouettes, de somme 1,
    # rappelés vers une moyenne simple pour rester stables.
    A = np.concatenate([np.stack([f[proches][:, k] for f in formes]) for k in range(3)])
    b = np.concatenate([vrai[:, k] for k in range(3)])
    w0 = np.full(len(proches), 1 / len(proches))
    lam, mu = 0.002, 50.0
    M = np.vstack([A, np.sqrt(lam) * np.eye(len(proches)), np.sqrt(mu) * np.ones((1, len(proches)))])
    y = np.concatenate([b, np.sqrt(lam) * w0, [np.sqrt(mu)]])
    w = np.linalg.lstsq(M, y, rcond=None)[0]
    erreur = np.abs(np.stack([f[proches] for f in formes]).transpose(0, 2, 1) @ w - vrai).max()
    regresseurs.append({"i": [nouveau[v] for v in proches], "w": [round(float(x), 5) for x in w], "e": round(float(erreur), 4)})
print(sorted([(r["e"], n) for n, r in zip(articulations, regresseurs)])[-12:])

# ---------- peau : 4 os par sommet ----------
poids = json.load(open(os.path.join(DATA, "rigs", "standard", "weights.game_engine.json")))["weights"]
W = np.zeros((len(P), len(noms)))
for nom, liste in poids.items():
    if nom in noms:
        for i, w in liste:
            W[i, noms.index(nom)] += w
W = W[utiles]
haut = np.argsort(-W, axis=1)[:, :4]
pw = np.take_along_axis(W, haut, axis=1)
somme = pw.sum(1, keepdims=True)
sans = somme[:, 0] == 0  # yeux : portés par la tête
haut[sans, 0], pw[sans, 0], somme[sans] = noms.index("head"), 1, 1
pw = np.round(pw / somme * 255).astype(np.uint8)
haut = haut.astype(np.uint8)

json.dump({
    "os": os_,
    "articulations": [{"n": n, "i": r["i"], "w": r["w"]} for n, r in zip(articulations, regresseurs)],
    "peau_os": base64.b64encode(haut.tobytes()).decode(),
    "peau_poids": base64.b64encode(pw.tobytes()).decode(),
}, open(SORTIE, "w"), separators=(",", ":"))
print("os", len(os_), "articulations", len(articulations), "sommets", len(utiles), "octets", os.path.getsize(SORTIE))
