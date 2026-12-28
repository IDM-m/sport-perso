"""Ombrage des creux (aisselles, cou, entre les doigts…), un octet par sommet et par sexe.

Lancé par exporter_corps.py : blender -b --factory-startup --python outils/occlusion.py
"""
import json, math, os, random
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

DOSSIER = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "modeles")
entete = json.load(open(os.path.join(DOSSIER, "corps.json")))
octets = open(os.path.join(DOSSIER, "corps.bin"), "rb").read()
ech = entete["echelle"]
ABAISSE = 0.36  # bras un peu abaissés pour le calcul des ombres (les poses à l'écran viennent du squelette)
RAYONS, PORTEE = 96, 2.2  # portée en décimètres


def lire(nom, type_):
    debut, taille = entete[nom]
    return np.frombuffer(octets, type_, taille, debut)


triangles = lire("indices", np.uint16).reshape(-1, 3).tolist()
bras = lire("bras", np.uint8) / 255
alea = random.Random(1)
directions = []
for i in range(RAYONS):  # hémisphère pondéré par le cosinus
    r, phi = math.sqrt((i + 0.5) / RAYONS), i * 2.39996323 + alea.random() * 0.1
    directions.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0, 1 - r * r))))

resultats = {}
for sexe in ("homme", "femme"):
    pos = (lire(f"base:{sexe}", np.int16) / ech).reshape(-1, 3)
    pose = pos.copy()
    for v in np.nonzero(bras)[0]:
        x, y = pos[v, 0], pos[v, 1]
        ex, ey = entete["epaules"]["r" if x < 0 else "l"][:2]
        a = (1 if x < 0 else -1) * ABAISSE * bras[v]
        pose[v, 0] = ex + (x - ex) * math.cos(a) - (y - ey) * math.sin(a)
        pose[v, 1] = ey + (x - ex) * math.sin(a) + (y - ey) * math.cos(a)
    points = [Vector(p) for p in pose]
    arbre = BVHTree.FromPolygons(points, triangles)
    normales = [Vector((0, 0, 0)) for _ in points]
    for a, b, c in triangles:
        n = (points[b] - points[a]).cross(points[c] - points[a])
        for v in (a, b, c):
            normales[v] += n
    ao = np.zeros(len(points), np.uint8)
    for v, (p, n) in enumerate(zip(points, normales)):
        n.normalize()
        t = n.orthogonal().normalized()
        u = n.cross(t)
        depart = p + n * 0.012
        cache = 0.0
        for x, y, z in directions:
            touche = arbre.ray_cast(depart, t * x + u * y + n * z, PORTEE)
            if touche[0] is not None:
                cache += 1 - 0.6 * touche[3] / PORTEE
        ao[v] = round(255 * max(0.0, 1 - cache / RAYONS))
    resultats[sexe] = ao

fin = bytearray(octets)
for sexe, ao in resultats.items():
    entete[f"ao:{sexe}"] = [len(fin), ao.size]
    fin += ao.tobytes() + b"\0" * (-ao.size % 4)
    print("ao", sexe, int(ao.min()), int(ao.mean()), int(ao.max()))
open(os.path.join(DOSSIER, "corps.bin"), "wb").write(bytes(fin))
json.dump(entete, open(os.path.join(DOSSIER, "corps.json"), "w"), separators=(",", ":"))
