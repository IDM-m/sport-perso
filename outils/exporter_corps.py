"""Fabrique modeles/corps.bin et corps.json à partir des données MakeHuman de l'extension MPFB.

Le maillage et les cibles MakeHuman sont sous licence CC0. Usage : python outils/exporter_corps.py
"""
import glob, gzip, json, os, sys
import numpy as np
from PIL import Image

candidats = glob.glob(os.path.expandvars(r"%APPDATA%/Blender Foundation/Blender/*/extensions/user_default/mpfb/data"))
DATA = sys.argv[1] if len(sys.argv) > 1 else max(candidats)
SORTIE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "modeles")

# ---------- maillage ----------
points, uvs, groupes, groupe = [], [], {}, None
for ligne in open(os.path.join(DATA, "3dobjs", "base.obj"), encoding="utf-8"):
    m = ligne.split()
    if not m:
        continue
    if m[0] == "v":
        points.append([float(x) for x in m[1:4]])
    elif m[0] == "vt":
        uvs.append([float(x) for x in m[1:3]])
    elif m[0] == "g":
        groupe = m[1]
    elif m[0] == "f":
        groupes.setdefault(groupe, []).append([tuple(int(i) - 1 if i else 0 for i in c.split("/")[:2]) for c in m[1:]])
P = np.array(points)


def cible(nom):
    """Déplacements d'une cible sur tous les sommets du maillage."""
    d = np.zeros_like(P)
    with gzip.open(os.path.join(DATA, "targets", nom + ".target.gz"), "rt") as f:
        for ligne in f:
            m = ligne.split()
            if len(m) == 4 and not ligne.startswith("#"):
                d[int(m[0])] = [float(x) for x in m[1:]]
    return d


GARDES = ["body", "helper-l-eye", "helper-r-eye"]
faces = [f for g in GARDES for f in groupes[g]]
utiles = sorted({v for f in faces for v, _ in f})
nouveau = {v: i for i, v in enumerate(utiles)}
triangles, uv_sommet = [], {}
for f in faces:
    for v, t in f:
        uv_sommet.setdefault(v, uvs[t])
    for i in range(1, len(f) - 1):
        triangles.append([nouveau[f[0][0]], nouveau[f[i][0]], nouveau[f[i + 1][0]]])
n = len(utiles)
corps_set = {v for f in groupes["body"] for v, _ in f}
oeil = np.array([v not in corps_set for v in utiles])

# ---------- formes de base ----------
formes = {}
for sexe, s in (("homme", "male"), ("femme", "female")):
    race = sum(cible(f"macrodetails/{r}-{s}-young") for r in ("african", "asian", "caucasian")) / 3
    u = lambda muscle, poids: cible(f"macrodetails/universal-{s}-young-{muscle}muscle-{poids}weight")
    milieu = u("average", "average")
    moyen = P + race + milieu
    ecarts = {"mince": u("average", "min") - milieu, "fort": u("average", "max") - milieu,
              "atone": u("min", "average") - milieu, "muscle": u("max", "average") - milieu}
    # Les coins (muscle et graisse ensemble) ne sont pas la simple somme des deux écarts.
    for muscle, nm in (("min", "atone"), ("max", "muscle")):
        for poids_, np_ in (("min", "mince"), ("max", "fort")):
            ecarts[f"{nm}_{np_}"] = u(muscle, poids_) - milieu - ecarts[nm] - ecarts[np_]
    formes[sexe] = (moyen, ecarts)

# ---------- bras : d'après le squelette ----------
poids = json.load(open(os.path.join(DATA, "rigs", "standard", "weights.game_engine.json")))["weights"]
bras = np.zeros(len(P))
for os_, liste in poids.items():
    if os_.startswith(("upperarm", "lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky")):
        for i, w in liste:
            bras[i] += w
haut_bras_d = np.zeros(len(P))
for i, w in poids["upperarm_r"]:
    haut_bras_d[i] = w

# ---------- mesures ----------
MESURES = {
    "taille_cm": "torso/measure-waist-circ",
    "hanches_cm": "torso/measure-hips-circ",
    "poitrine_cm": "torso/measure-bust-circ",
    "bras_cm": "arms/measure-upperarm-circ",
    "cuisse_cm": "legs/measure-thigh-circ",
}
morphs, niveaux = {}, {}
base_h = formes["homme"][0]
for cle, nom in MESURES.items():
    plus, moins = cible(nom + "-incr"), cible(nom + "-decr")
    morphs[cle + "+"], morphs[cle + "-"] = plus, moins
    w = np.linalg.norm(plus, axis=1) * np.array([i in corps_set for i in range(len(P))])
    if cle in ("bras_cm", "cuisse_cm"):
        w = w * (P[:, 0] < 0)  # un seul côté : on mesure le membre droit du personnage
    centre = (base_h[utiles] * w[utiles, None]).sum(0) / w[utiles].sum()
    normale = np.array([0.0, 1.0, 0.0])
    if cle == "bras_cm":
        membre = base_h[haut_bras_d > 0.6]
        normale = np.linalg.svd(membre - membre.mean(0))[2][0]
        normale = normale if normale[1] > 0 else -normale
    niveaux[cle] = {"sommet": int(np.argsort(-w[utiles])[0]), "centre": centre.tolist(), "normale": normale.tolist()}


epaules = {}
for cote in ("l", "r"):
    sommets = sorted({v for f in groupes[f"joint-{cote}-shoulder"] for v, _ in f})
    epaules[cote] = sommets
# ---------- couleurs ----------
def masque(nom):
    img = np.array(Image.open(os.path.join(DATA, "textures", f"mpfb_{nom}.jpg")).convert("L"), dtype=float) / 255
    h, l = img.shape
    return np.array([img[int((1 - uv_sommet[v][1]) * (h - 1)) % h, int(uv_sommet[v][0] * (l - 1)) % l] for v in utiles])


def melange(couleur, teinte, k):
    return couleur + (np.array(teinte) - couleur) * np.clip(k, 0, 1)[:, None]


peau = np.tile(np.array([188.0, 138.0, 112.0]), (n, 1))
oreilles = masque("ears")
peau = melange(peau, [178, 112, 96], oreilles * 0.45)
peau = melange(peau, [160, 90, 84], masque("lips"))
peau = melange(peau, [205, 158, 140], masque("fingernails"))
peau = melange(peau, [205, 158, 140], masque("toenails"))
peau = melange(peau, [150, 100, 84], masque("eyelids") * 0.35)
# ---------- écriture ----------
ECH = 2000  # unités du fichier (décimètres) vers entiers
blocs, entete, pos = [], {"sommets": n, "triangles": len(triangles), "echelle": ECH, "niveaux": niveaux,
          "epaules": {c: base_h[s].mean(0).tolist() for c, s in epaules.items()}}, 0


def ajouter(nom, tableau):
    global pos
    octets = tableau.tobytes()
    octets += b"\0" * (-len(octets) % 4)
    entete[nom] = [pos, tableau.size]
    blocs.append(octets)
    pos += len(octets)


def creux(nom, delta):
    d = delta[utiles]
    idx = np.where(np.abs(d).max(1) > 1 / ECH)[0]
    ajouter(f"i:{nom}", idx.astype(np.uint16))
    ajouter(f"d:{nom}", np.round(d[idx] * ECH).astype(np.int16))


ajouter("indices", np.array(triangles, dtype=np.uint16))
for sexe, (moyen, ecarts) in formes.items():
    ajouter(f"base:{sexe}", np.round(moyen[utiles] * ECH).astype(np.int16))
    for nom, d in ecarts.items():
        creux(f"{nom}:{sexe}", d)
for nom, d in morphs.items():
    creux(nom, d)
ajouter("couleurs", peau.round().astype(np.uint8))
ajouter("yeux", oeil.astype(np.uint8))
# Part du bras (0-255) : ne pas habiller ni mesurer le bras avec le torse, et l'abaisser à l'écran.
ajouter("bras", np.round(np.clip(bras[utiles], 0, 1) * 255).astype(np.uint8))
ajouter("membre", (haut_bras_d[utiles] > 0.45).astype(np.uint8))

os.makedirs(SORTIE, exist_ok=True)
open(os.path.join(SORTIE, "corps.bin"), "wb").write(b"".join(blocs))
json.dump(entete, open(os.path.join(SORTIE, "corps.json"), "w"), separators=(",", ":"))
print("sommets", n, "triangles", len(triangles), "octets", pos)
for c, v in niveaux.items():
    print(c, [round(x, 2) for x in v["centre"]], [round(x, 2) for x in v["normale"]])
y = base_h[utiles][:, 1]
print("y", round(y.min(), 2), round(y.max(), 2), "x max", round(np.abs(base_h[utiles][:, 0]).max(), 2))
e = base_h[utiles][oeil]
print("oeil d", e[e[:, 0] < 0].mean(0).round(3), e[e[:, 0] < 0].max(0).round(3), "g", e[e[:, 0] > 0].mean(0).round(3))

# ---------- ombrage des creux (Blender) ----------
import subprocess
blender = max(glob.glob(r"C:/Program Files/Blender Foundation/*/blender.exe"))
script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "occlusion.py")
r = subprocess.run([blender, "-b", "--factory-startup", "--python-exit-code", "1", "--python", script], capture_output=True, text=True)
print("\n".join(l for l in r.stdout.splitlines() if l.startswith("ao ") or "Error" in l))
r.check_returncode()
