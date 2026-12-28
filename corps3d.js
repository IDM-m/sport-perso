// ============================================================
// Corps en 3D : un corps humain déformé jusqu'à vos mensurations
// ============================================================
// Maillage et déformations MakeHuman (licence CC0), exportés par outils/exporter_corps.py.
// Pour chaque mesure, on pose un mètre ruban virtuel sur le modèle et on ajuste la forme
// jusqu'à ce que son tour égale la valeur saisie. Rien n'est chargé avant l'ouverture de l'onglet.

const THREE_JS = {
  src: "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js",
  sri: "sha384-qOkzR5Ke/XkQxuGVJ9hpFEpDlcoLtWwVYhnJf06cLIZa2vaIptSqaubivErzmD5O",
};

const CADRES = { tout: [0.5, 1.08, 0.88], torse: [0.68, 0.56, 0.62], visage: [0.915, 0.21, 0.19] }; // centre, hauteur, largeur
const vue3d = { temps: null, corps: null, anneaux: [], pivots: [], pose: "repos", modeCouleur: { value: 0 }, montre: { value: 0 }, cadre: "tout", zoom: 1, foyer: 0.66, rendu: null, scene: null, camera: null, groupe: null, reperes: [], angle: 0.35, hauteur: 175, modele: null, chargement: null };

function chargerThree() {
  if (window.THREE) return Promise.resolve();
  return new Promise((ok, ko) => {
    const s = document.createElement("script");
    Object.assign(s, { src: THREE_JS.src, integrity: THREE_JS.sri, crossOrigin: "anonymous", onload: ok, onerror: () => { s.remove(); ko(); } });
    document.head.appendChild(s);
  });
}

async function chargerModele() {
  const [entete, octets, squelette] = await Promise.all(["modeles/corps.json", "modeles/corps.bin", "modeles/squelette.json"].map(async (url) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url);
    return url.endsWith("json") ? r.json() : r.arrayBuffer();
  }));
  const lire = (nom, Type) => new Type(octets, entete[nom][0], entete[nom][1]);
  const creux = (nom) => ({ i: lire(`i:${nom}`, Uint16Array), d: lire(`d:${nom}`, Int16Array) });
  const formes = {};
  for (const s of ["homme", "femme"]) {
    formes[s] = { base: lire(`base:${s}`, Int16Array), ao: lire(`ao:${s}`, Uint8Array) };
    for (const n of ["mince", "fort", "atone", "muscle", "atone_mince", "atone_fort", "muscle_mince", "muscle_fort"]) formes[s][n] = creux(`${n}:${s}`);
  }
  const morphs = {};
  for (const [k] of MESURES) morphs[k] = { plus: creux(`${k}+`), moins: creux(`${k}-`) };
  return {
    entete, formes, morphs,
    squelette: chargerSquelette(squelette, entete.sommets),
    indices: lire("indices", Uint16Array),
    couleurs: lire("couleurs", Uint8Array),
    yeux: lire("yeux", Uint8Array),
    bras: lire("bras", Uint8Array),
    membre: lire("membre", Uint8Array),
  };
}

function preparer3d() {
  vue3d.chargement ||= chargerThree()
    .then(async () => { vue3d.modele ||= await chargerModele(); if (!vue3d.rendu) { preparerScene(); ambiance($("#corps3d-ambiance").value); } })
    .catch((e) => { vue3d.chargement = null; throw e; });
  return vue3d.chargement;
}

// ---------------- LES MESURES À MONTRER ----------------
function profil3d() {
  const H = Number(state.profil?.taille_cm) || 175;
  const sexe = state.profil?.sexe === "femme" ? "femme" : "homme";
  return { H, sexe };
}

// La saisie en cours d'abord (mise à jour en direct), sinon la dernière mesure jusqu'à la date choisie.
function mesuresAffichees() {
  const date = $("#mens-date").value || toDateStr();
  const valeurs = {}, debut = {};
  for (const [k, , min, max] of MESURES) {
    const saisie = parseDecimal($(`#mens-${k}`).value);
    const passees = mensurations.filter((m) => m[k] != null);
    const avant = passees.filter((m) => m.date <= date).pop();
    const v = saisie >= min && saisie <= max ? saisie : avant ? Number(avant[k]) : null;
    valeurs[k] = v;
    debut[k] = passees.length ? Number(passees[0][k]) : v;
  }
  return { valeurs, debut };
}

// ---------------- LA FORME ----------------
const appliquer = (pos, morph, poids, echelle) => {
  if (!poids) return;
  const { i, d } = morph, f = poids / echelle;
  for (let n = 0; n < i.length; n++) {
    const v = i[n] * 3;
    pos[v] += d[n * 3] * f; pos[v + 1] += d[n * 3 + 1] * f; pos[v + 2] += d[n * 3 + 2] * f;
  }
};

// Positions en centimètres, pieds à zéro, pour une corpulence et des réglages donnés.
function positions(reglages, compo) {
  const m = vue3d.modele, { H, sexe } = profil3d(), ech = m.entete.echelle;
  const forme = m.formes[sexe];
  const pos = Float32Array.from(forme.base, (x) => x / ech);
  // Graisse et musculature, puis leur combinaison.
  const gras = compo.w > 0 ? "fort" : "mince", mus = compo.m > 0 ? "muscle" : "atone";
  appliquer(pos, forme[gras], Math.abs(compo.w), ech);
  appliquer(pos, forme[mus], Math.abs(compo.m), ech);
  appliquer(pos, forme[`${mus}_${gras}`], Math.abs(compo.w * compo.m), ech);
  for (const [k] of MESURES) appliquer(pos, reglages[k] >= 0 ? m.morphs[k].plus : m.morphs[k].moins, Math.abs(reglages[k]), ech);
  let bas = Infinity, haut = -Infinity;
  for (let v = 1; v < pos.length; v += 3) { bas = Math.min(bas, pos[v]); haut = Math.max(haut, pos[v]); }
  const k = H / (haut - bas);
  for (let v = 0; v < pos.length; v += 3) { pos[v] *= k; pos[v + 1] = (pos[v + 1] - bas) * k; pos[v + 2] *= k; }
  pos.repere = { k, bas };
  return pos;
}

// Enveloppe convexe en 2D (chaîne monotone) : un mètre ruban ne suit pas les creux.
function enveloppe(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const tourne = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const moitie = (liste) => {
    const h = [];
    for (const p of liste) {
      while (h.length > 1 && tourne(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return moitie(points).concat(moitie([...points].reverse()));
}

// Coupe le modèle au niveau d'une mesure et renvoie le tour (cm) et le tracé du ruban.
function ruban(pos, cle) {
  const m = vue3d.modele, niveau = m.entete.niveaux[cle], o = niveau.sommet * 3;
  const c = [pos[o], pos[o + 1], pos[o + 2]], n = niveau.normale;
  // Deux axes du plan de coupe.
  const l = Math.hypot(n[1], n[0]) || 1, u = [n[1] / l, -n[0] / l, 0];
  const w = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]];
  const garde = (v) => {
    if (m.yeux[v]) return false;
    if (cle === "bras_cm") return m.membre[v] === 1;
    if (m.bras[v] > 115) return false;
    return cle !== "cuisse_cm" || pos[v * 3] < 0;
  };
  const distance = (v) => (pos[v * 3] - c[0]) * n[0] + (pos[v * 3 + 1] - c[1]) * n[1] + (pos[v * 3 + 2] - c[2]) * n[2];
  const points = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    const tri = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    if (!garde(tri[0]) || !garde(tri[1]) || !garde(tri[2])) continue;
    const d = tri.map(distance);
    for (let e = 0; e < 3; e++) {
      const a = e, b = (e + 1) % 3;
      if ((d[a] < 0) === (d[b] < 0)) continue;
      const f = d[a] / (d[a] - d[b]);
      const p = [0, 1, 2].map((j) => pos[tri[a] * 3 + j] + (pos[tri[b] * 3 + j] - pos[tri[a] * 3 + j]) * f - c[j]);
      points.push([p[0] * u[0] + p[1] * u[1] + p[2] * u[2], p[0] * w[0] + p[1] * w[1] + p[2] * w[2]]);
    }
  }
  const bord = enveloppe(points);
  let tour = 0;
  bord.forEach((p, i) => { const q = bord[(i + 1) % bord.length]; tour += Math.hypot(q[0] - p[0], q[1] - p[1]); });
  return { tour, trace: bord.map(([x, y]) => [0, 1, 2].map((j) => c[j] + u[j] * x + w[j] * y)) };
}

// Ajuste chaque réglage jusqu'à ce que le ruban égale la mesure (méthode de la sécante).
function ajuster(valeurs, compo) {
  // Tour de taille pas mesuré : celui qui correspond à la part de graisse estimée (formule RFM à
  // l'envers). Le corps suit ainsi les kilos, même sans mètre ruban.
  if (valeurs.taille_cm == null) {
    const { H } = profil3d(), femme = profil3d().sexe === "femme";
    valeurs = { ...valeurs, taille_cm: (20 * H) / ((femme ? 76 : 64) - compo.gras) };
  }
  const reglages = Object.fromEntries(MESURES.map(([k]) => [k, 0]));
  for (let passe = 0; passe < 4; passe++) {
    for (const [k] of MESURES) {
      if (valeurs[k] == null) continue;
      const tour = ruban(positions(reglages, compo), k).tour;
      if (Math.abs(valeurs[k] - tour) < 0.2) continue;
      const pas = valeurs[k] > tour ? 0.4 : -0.4;
      const pente = (ruban(positions({ ...reglages, [k]: reglages[k] + pas }, compo), k).tour - tour) / pas;
      if (pente > 0.2) reglages[k] = Math.max(-3, Math.min(3, reglages[k] + (valeurs[k] - tour) / pente));
    }
  }
  return reglages;
}

// ---------------- LA POSE ----------------
// Le corps bouge comme un vrai squelette : chaque os tourne autour de son articulation et entraîne
// ses enfants (épaule → coude → poignet → doigts) ; chaque point de peau suit jusqu'à 4 os à la fois,
// d'où des plis d'épaule, de coude et de doigts progressifs.
//
// Une pose décrit le côté gauche du personnage (x > 0) ; le droit est son reflet, sauf pour un os
// nommé avec son côté (« thigh_r »). Axes du monde : x vers sa gauche, y vers le haut, z vers l'avant.
// - ["vers", d] : l'os pointe dans la direction d ; pour le bras, ["vers", d, a] tourne aussi le bras
//   sur lui-même pour que le coude plie l'avant-bras vers a (une vraie charnière, sans torsion) ;
// - ["paume", d] (avant-bras) : tourne l'avant-bras et le poignet pour que la paume regarde vers d ;
// - ["suit"] : l'os prolonge son parent (main dans l'axe de l'avant-bras) ;
// - ["atteindre", { os, decale, coude }] (bras) : le poignet va se poser sur un point du corps (articulation
//   de l'os `os`, décalée de `decale` cm), le coude partant vers `coude` ; l'avant-bras suit avec ["vers", "atteint"] ;
// - ["doigt", deg] : plie vers la paume (doigts, poignet) ; ["ecart", deg] : écarte un doigt dans le
//   plan de la main ; ["x"|"y"|"z"|"long", deg] : rotation simple.
// Les rotations d'une liste s'appliquent de la dernière à la première.
const MAIN_DETENDUE = { // doigts resserrés et un peu plus pliés au bout, comme une main au repos
  index_01: [["ecart", -7], ["doigt", 12]], index_02: [["doigt", 22]], index_03: [["doigt", 14]],
  middle_01: [["doigt", 15]], middle_02: [["doigt", 28]], middle_03: [["doigt", 16]],
  ring_01: [["ecart", 4], ["doigt", 18]], ring_02: [["doigt", 32]], ring_03: [["doigt", 17]],
  pinky_01: [["ecart", 8], ["doigt", 22]], pinky_02: [["doigt", 34]], pinky_03: [["doigt", 18]],
  // Le pouce est tourné par rapport aux autres doigts : il se replie avec un angle négatif.
  thumb_01: [["ecart", -50], ["doigt", -40], ["long", -40]], thumb_02: [["doigt", -10]], thumb_03: [["doigt", -14]],
};
const POING = { // pouce replié par-dessus l'index et le majeur
  index_01: [["doigt", 82]], index_02: [["doigt", 88]], index_03: [["doigt", 40]],
  middle_01: [["doigt", 86]], middle_02: [["doigt", 88]], middle_03: [["doigt", 40]],
  ring_01: [["doigt", 88]], ring_02: [["doigt", 88]], ring_03: [["doigt", 40]],
  pinky_01: [["doigt", 90]], pinky_02: [["doigt", 88]], pinky_03: [["doigt", 40]],
  thumb_01: [["ecart", 5], ["doigt", 15], ["long", -60]], thumb_02: [["doigt", -60]], thumb_03: [["doigt", -48]],
};
const POSES = {
  // Debout, détendu : appui sur la jambe droite, genou gauche relâché, bassin et épaules qui se
  // compensent, bras tombants un peu fléchis, paumes vers les cuisses, mains souples.
  repos: {
    ...MAIN_DETENDUE,
    pelvis: [["z", -2.2]], spine_01: [["z", 1.2]], spine_02: [["z", 0.8]], spine_03: [["z", 0.8], ["x", -1.5]],
    neck_01: [["z", -1.2], ["y", 3]], head: [["z", -1.5], ["x", 2]],
    clavicle: [["z", -3]],
    upperarm: [["vers", [0.22, -0.97, 0.03], [0.2, -0.96, 0.18]]],
    lowerarm: [["paume", [-0.8, 0, -0.35]], ["vers", [0.2, -0.96, 0.18]]],
    hand: [["ecart", -22], ["doigt", 10], ["suit"]],
    thigh_l: [["x", -5], ["z", -2.5], ["y", 9]], calf_l: [["x", 11]], foot_l: [["x", -5], ["z", 2]],
    thigh_r: [["z", 2.6]], foot_r: [["z", -0.6]],
  },
  // Bras le long du corps, comme pour une photo de face : symétrique, posé.
  long: {
    ...MAIN_DETENDUE,
    clavicle: [["z", -3]],
    upperarm: [["vers", [0.09, -1, 0.02], [0.05, -1, 0.12]]],
    lowerarm: [["paume", [-1, 0, -0.15]], ["vers", [0.05, -1, 0.12]]],
    hand: [["ecart", -22], ["doigt", 6], ["suit"]],
    thigh: [["z", -1.5]], foot: [["z", 1.5]],
  },
  // Mains sur les hanches : poignets posés sur le haut des hanches, coudes ouverts vers l'arrière.
  hanches: {
    ...MAIN_DETENDUE,
    spine_03: [["x", -2]], head: [["x", -1]],
    upperarm: [["atteindre", { os: "thigh", decale: [7, 12, 1], coude: [0.6, 0, -0.8] }]],
    lowerarm: [["paume", [-1, -0.1, 0]], ["vers", "atteint"]],
    hand: [["doigt", -30], ["suit"]],
    thigh: [["z", 2.5]], foot: [["z", -2.5]],
  },
  // Double biceps de face : bras à l'horizontale, avant-bras dressés, poings serrés, torse sorti.
  biceps: {
    ...POING,
    spine_02: [["x", -2]], spine_03: [["x", -3]], neck_01: [["x", 3]], head: [["x", -2]],
    clavicle: [["z", 6]],
    upperarm: [["vers", [0.97, 0.2, -0.05], [-0.2, 0.96, 0.15]]],
    lowerarm: [["paume", [-0.9, 0, -0.4]], ["vers", [-0.2, 0.96, 0.15]]],
    hand: [["doigt", 22]],
    thigh: [["z", 3]], foot: [["z", -3]],
  },
};
const OS_DES_MESURES = { taille_cm: "spine_01", hanches_cm: "pelvis", poitrine_cm: "spine_03", bras_cm: "upperarm_r", cuisse_cm: "thigh_r" };

function chargerSquelette(s, n) {
  const octets = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const indice = Object.fromEntries(s.os.map((o, i) => [o.n, i]));
  return { ...s, indice, peauOs: octets(s.peau_os), peauPoids: octets(s.peau_poids), n };
}

// Articulations du corps tel qu'il est (gros, mince, musclé…), en centimètres.
function articulations(pos) {
  return vue3d.modele.squelette.articulations.map(({ i, w }) => {
    const p = new THREE.Vector3();
    for (let k = 0; k < i.length; k++) { p.x += pos[i[k] * 3] * w[k]; p.y += pos[i[k] * 3 + 1] * w[k]; p.z += pos[i[k] * 3 + 2] * w[k]; }
    return p;
  });
}

// Angle (autour de l'axe a) qui amène u sur v, une fois les deux ramenés dans le plan perpendiculaire.
function angleAutour(u, v, a) {
  const pu = u.clone().projectOnPlane(a), pv = v.clone().projectOnPlane(a);
  if (pu.lengthSq() < 1e-8 || pv.lengthSq() < 1e-8) return 0;
  return Math.atan2(pu.clone().cross(pv).dot(a), pu.dot(pv));
}

// Rotation de chaque os pour une pose (quaternions, par rapport à son parent).
function rotationsPose(J, nom) {
  const s = vue3d.modele.squelette, pose = POSES[nom] || POSES.repos;
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const os = s.os, rots = os.map(() => new THREE.Quaternion()), monde = [];
  const dirOs = (b) => J[os[b].t].clone().sub(J[os[b].h]).normalize();
  const enfant = (b, prefixe) => os.findIndex((o) => o.p === b && o.n.startsWith(prefixe));
  // Normale de la paume, vers l'intérieur de la main.
  const paume = (cote) => {
    const h = J[os[s.indice[`hand_${cote}`]].h];
    const a = J[os[s.indice[`index_01_${cote}`]].h].clone().sub(h), b = J[os[s.indice[`pinky_01_${cote}`]].h].clone().sub(h);
    return a.cross(b).normalize().multiplyScalar(cote === "l" ? -1 : 1);
  };
  const regles = {}; // os → { opérations, côté } ou { reflet : os de gauche }
  for (const [cle, ops] of Object.entries(pose)) {
    if (s.indice[cle] != null) regles[s.indice[cle]] = { ops, cote: /_([lr])$/.exec(cle)?.[1] || "l" };
    else if (s.indice[`${cle}_l`] != null) regles[s.indice[`${cle}_l`]] = { ops, cote: "l" };
  }
  os.forEach((o, b) => {
    if (o.n.endsWith("_r") && !regles[b]) regles[b] = { reflet: s.indice[o.n.replace(/_r$/, "_l")] };
  });
  const tordreMain = {}; // part de la rotation de l'avant-bras laissée au poignet
  const mats = [], atteint = {}; // matrices des os déjà calculés ; direction d'avant-bras trouvée
  const tete = (b) => J[os[b].h].clone().applyMatrix4(os[b].p < 0 ? new THREE.Matrix4() : mats[os[b].p]); // articulation posée
  // Le côté gauche d'abord : le droit en est le reflet.
  const ordre = [...os.keys()].sort((a, b) => os[a].n.endsWith("_r") - os[b].n.endsWith("_r"));
  for (const b of ordre) {
    const o = os[b];
    const parent = o.p < 0 ? new THREE.Quaternion() : monde[o.p], inverse = parent.clone().invert();
    const regle = regles[b];
    let q = new THREE.Quaternion();
    if (regle?.reflet != null) {
      const g = rots[regle.reflet];
      q.set(g.x, -g.y, -g.z, g.w);
    } else if (regle) {
      const dir = dirOs(b), local = (v) => new THREE.Vector3(...v).normalize().applyQuaternion(inverse);
      for (const [axe, val, val2] of [...regle.ops].reverse()) {
        let r;
        if (axe === "atteindre") {
          // Bras et avant-bras placés pour que le poignet touche un point du corps (deux os, une charnière).
          const av = enfant(b, "lowerarm"), main = enfant(av, "hand");
          const lb = J[os[av].h].distanceTo(J[os[b].h]), la = J[os[main].h].distanceTo(J[os[av].h]);
          const appui = s.indice[`${val.os}_${regle.cote}`], k = profil3d().H / 175;
          const point = J[os[appui].h].clone().add(new THREE.Vector3(...val.decale).multiplyScalar(k))
            .applyMatrix4(mats[os[appui].p] || new THREE.Matrix4());
          const S = tete(b), d = Math.min(point.distanceTo(S), (la + lb) * 0.995), u = point.clone().sub(S).normalize();
          const x = (lb * lb - la * la + d * d) / (2 * d), h = Math.sqrt(Math.max(0, lb * lb - x * x));
          const perp = new THREE.Vector3(...val.coude).normalize().projectOnPlane(u).normalize();
          const E = S.clone().addScaledVector(u, x).addScaledVector(perp, h), T = S.clone().addScaledVector(u, d);
          atteint[av] = T.clone().sub(E).toArray();
          const cible = local(E.clone().sub(S).toArray()), actuel = dir.clone().applyQuaternion(q);
          r = new THREE.Quaternion().setFromUnitVectors(actuel, cible);
          const f = dirOs(av).applyQuaternion(q).applyQuaternion(r);
          r.premultiply(new THREE.Quaternion().setFromAxisAngle(cible, angleAutour(f, local(atteint[av]), cible)));
        } else if (axe === "vers") {
          const cible = local(val === "atteint" ? atteint[b] : val), actuel = dir.clone().applyQuaternion(q);
          r = new THREE.Quaternion().setFromUnitVectors(actuel, cible);
          if (val2) { // tourne le bras sur lui-même : le coude plie vers val2
            const av = enfant(b, "lowerarm"), f = dirOs(av).applyQuaternion(q).applyQuaternion(r);
            r.premultiply(new THREE.Quaternion().setFromAxisAngle(cible, angleAutour(f, local(val2), cible)));
          }
        } else if (axe === "suit") { // dans le prolongement de l'os parent
          r = new THREE.Quaternion().setFromUnitVectors(dir.clone().applyQuaternion(q), dirOs(o.p));
        } else if (axe === "paume") {
          const axeAv = dir.clone().applyQuaternion(q), n = paume(regle.cote).applyQuaternion(q);
          const angle = angleAutour(n, local(val), axeAv);
          r = new THREE.Quaternion().setFromAxisAngle(axeAv, angle * 0.55);
          tordreMain[b] = { angle: angle * 0.45 };
        } else {
          const a = axe === "x" ? X : axe === "y" ? Y : axe === "z" ? Z : axe === "long" ? dir
            : axe === "ecart" ? paume(regle.cote) : dir.clone().cross(paume(regle.cote)).normalize();
          r = new THREE.Quaternion().setFromAxisAngle(a, (val * Math.PI) / 180);
        }
        q.premultiply(r);
      }
    }
    // Le poignet prend sa part de la rotation de l'avant-bras (moins de peau tordue).
    const t = tordreMain[o.p];
    if (t && o.n.startsWith("hand")) q.premultiply(new THREE.Quaternion().setFromAxisAngle(dirOs(o.p), t.angle));
    rots[b] = q;
    monde[b] = parent.clone().multiply(q);
    const L = new THREE.Matrix4().makeRotationFromQuaternion(q), h = J[o.h], hr = h.clone().applyMatrix4(L);
    L.setPosition(h.x - hr.x, h.y - hr.y, h.z - hr.z);
    mats[b] = o.p < 0 ? L : mats[o.p].clone().multiply(L);
  }
  return rots;
}

// Matrice de chaque os : sa rotation autour de son articulation, après celle de ses parents.
function matricesOs(J, rots) {
  const s = vue3d.modele.squelette, G = [];
  s.os.forEach((o, b) => {
    const h = J[o.h], L = new THREE.Matrix4().makeRotationFromQuaternion(rots[b]);
    const r = h.clone().applyMatrix4(L);
    L.setPosition(h.x - r.x, h.y - r.y, h.z - r.z);
    G[b] = o.p < 0 ? L : G[o.p].clone().multiply(L);
  });
  return G;
}

// Biceps qui gonfle quand le coude se plie : part de chaque sommet (zone du biceps, bords adoucis).
function partBiceps(sexe) {
  vue3d.biceps ||= {};
  if (vue3d.biceps[sexe]) return vue3d.biceps[sexe];
  const zone = zonesDuCorps(sexe), b = ZONES.indexOf("biceps");
  const part = lisser(Float32Array.from(zone, (z) => (z === b ? 1 : 0)), vue3d.modele.indices, 3);
  const liste = [];
  for (let v = 0; v < part.length; v++) if (part[v] > 0.02) liste.push(v);
  return (vue3d.biceps[sexe] = { part, liste });
}

// Avant d'habiller : gonfle le biceps de chaque bras selon la flexion du coude (bras posé).
function gonfler(pos, J, G) {
  const s = vue3d.modele.squelette, { part, liste } = partBiceps(profil3d().sexe), k = profil3d().H / 175;
  const r = Float32Array.from(pos), I = (n) => s.indice[n];
  for (const cote of ["l", "r"]) {
    const bras = I(`upperarm_${cote}`), av = I(`lowerarm_${cote}`), main = I(`hand_${cote}`);
    const S = J[s.os[bras].h], E = J[s.os[av].h];
    const Sp = S.clone().applyMatrix4(G[bras]), Ep = E.clone().applyMatrix4(G[av]), Wp = J[s.os[main].h].clone().applyMatrix4(G[main]);
    const flexion = Math.PI - Sp.clone().sub(Ep).angleTo(Wp.clone().sub(Ep));
    const f = borne((flexion - 0.8) / 0.7, 0, 1), force = f * f * (3 - 2 * f) * 1.9 * k;
    if (!force) continue;
    const u = E.clone().sub(S), long = u.length();
    u.divideScalar(long);
    const p = new THREE.Vector3();
    for (const v of liste) {
      if ((pos[v * 3] < 0) !== (cote === "r")) continue;
      p.set(pos[v * 3] - S.x, pos[v * 3 + 1] - S.y, pos[v * 3 + 2] - S.z);
      const t = p.dot(u) / long;
      if (t < 0.15 || t > 0.95) continue;
      const bosse = Math.sin((Math.PI * (t - 0.15)) / 0.8) ** 1.5; // plus haut vers le milieu du bras
      p.addScaledVector(u, -p.dot(u)).normalize();
      const d = force * bosse * part[v];
      r[v * 3] += p.x * d; r[v * 3 + 1] += p.y * d; r[v * 3 + 2] += p.z * d;
    }
  }
  return r;
}

// Applique les os à la peau, puis repose les pieds au sol. Mélange en « double quaternion » : un coude
// ou une épaule pliés gardent leur volume, là où une simple moyenne de matrices les aplatit.
function habiller(pos, G, J) {
  const s = vue3d.modele.squelette, r = new Float32Array(pos.length);
  if (J) pos = gonfler(pos, J, G);
  const q = new THREE.Quaternion(), dq = new Float32Array(G.length * 8);
  G.forEach((g, b) => {
    q.setFromRotationMatrix(g);
    const e = g.elements, tx = e[12], ty = e[13], tz = e[14], o = b * 8;
    dq[o] = q.w; dq[o + 1] = q.x; dq[o + 2] = q.y; dq[o + 3] = q.z;
    dq[o + 4] = -0.5 * (tx * q.x + ty * q.y + tz * q.z);
    dq[o + 5] = 0.5 * (q.w * tx + ty * q.z - tz * q.y);
    dq[o + 6] = 0.5 * (q.w * ty + tz * q.x - tx * q.z);
    dq[o + 7] = 0.5 * (q.w * tz + tx * q.y - ty * q.x);
  });
  let bas = Infinity;
  for (let v = 0; v < s.n; v++) {
    let w0 = 0, x0 = 0, y0 = 0, z0 = 0, w1 = 0, x1 = 0, y1 = 0, z1 = 0, premier = -1;
    for (let k = 0; k < 4; k++) {
      let w = s.peauPoids[v * 4 + k] / 255;
      if (!w) continue;
      const o = s.peauOs[v * 4 + k] * 8;
      if (premier < 0) premier = o;
      else if (dq[o] * dq[premier] + dq[o + 1] * dq[premier + 1] + dq[o + 2] * dq[premier + 2] + dq[o + 3] * dq[premier + 3] < 0) w = -w;
      w0 += w * dq[o]; x0 += w * dq[o + 1]; y0 += w * dq[o + 2]; z0 += w * dq[o + 3];
      w1 += w * dq[o + 4]; x1 += w * dq[o + 5]; y1 += w * dq[o + 6]; z1 += w * dq[o + 7];
    }
    const n = Math.hypot(w0, x0, y0, z0) || 1;
    w0 /= n; x0 /= n; y0 /= n; z0 /= n; w1 /= n; x1 /= n; y1 /= n; z1 /= n;
    const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
    // Rotation : p + 2w(v×p) + 2 v×(v×p)
    const cx = y0 * pz - z0 * py + w0 * px, cy = z0 * px - x0 * pz + w0 * py, cz = x0 * py - y0 * px + w0 * pz;
    let rx = px + 2 * (y0 * cz - z0 * cy), ry = py + 2 * (z0 * cx - x0 * cz), rz = pz + 2 * (x0 * cy - y0 * cx);
    // Translation : 2 (w·d − dw·v + v×d)
    rx += 2 * (w0 * x1 - w1 * x0 + y0 * z1 - z0 * y1);
    ry += 2 * (w0 * y1 - w1 * y0 + z0 * x1 - x0 * z1);
    rz += 2 * (w0 * z1 - w1 * z0 + x0 * y1 - y0 * x1);
    r[v * 3] = rx; r[v * 3 + 1] = ry; r[v * 3 + 2] = rz;
    bas = Math.min(bas, ry);
  }
  for (let v = 1; v < r.length; v += 3) r[v] -= bas;
  const sol = new THREE.Matrix4().makeTranslation(0, -bas, 0);
  r.os = G.map((g) => sol.clone().multiply(g));
  return r;
}

// Plus grand écart du corps posé par rapport à son axe (bras levés compris), en centimètres.
function demiLargeur(pos) {
  let l = 0;
  for (let v = 0; v < pos.length; v += 3) l = Math.max(l, Math.abs(pos[v]));
  return l;
}

function poser(pos, nom = vue3d.pose) {
  const J = articulations(pos);
  return habiller(pos, matricesOs(J, rotationsPose(J, nom)), J);
}

// Passe en douceur d'une pose à l'autre sur le corps affiché.
function changerPose(nom, fin) {
  const repos = vue3d.repos, geo = vue3d.corps?.geometry;
  if (!repos || !geo || vue3d.pivots.length > 1) return fin();
  cancelAnimationFrame(vue3d.animationPose);
  const J = articulations(repos), de = rotationsPose(J, vue3d.poseAffichee || "repos"), vers = rotationsPose(J, nom);
  const debut = performance.now(), duree = 650;
  for (const o of vue3d.anneaux) o.visible = false;
  vue3d.enTransition = true;
  const pas = (t) => {
    const f = Math.min(1, Math.max(0, t - debut) / duree), k = f * f * (3 - 2 * f);
    const r = habiller(repos, matricesOs(J, de.map((q, b) => q.clone().slerp(vers[b], k))), J);
    geo.attributes.position.array.set(r);
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    dessiner();
    if (f < 1) vue3d.animationPose = requestAnimationFrame(pas);
    else { vue3d.enTransition = false; fin(); }
  };
  vue3d.animationPose = requestAnimationFrame(pas);
}

// ---------------- LA RESPIRATION ----------------
// Au repos, le corps respire doucement (cage qui se soulève, épaules qui suivent), le bassin se balance
// à peine et la tête bouge un peu. Seulement quand la vue est à l'écran, et pas si l'appareil demande
// moins d'animations.
function vivre(t) {
  vue3d.vie = requestAnimationFrame(vivre);
  const geo = vue3d.corps?.geometry;
  if (!geo || !vue3d.repos || vue3d.enTransition || !vue3d.visible || document.hidden || vue3d.pivots.length > 1
    || $("#corps3d").classList.contains("passe") || t - (vue3d.derniereVie || 0) < 66) return;
  vue3d.derniereVie = t;
  const repos = vue3d.repos, s = vue3d.modele.squelette, I = (n) => s.indice[n];
  if (vue3d.vieCache?.repos !== repos || vue3d.vieCache.pose !== vue3d.poseAffichee) {
    const J = articulations(repos);
    vue3d.vieCache = { repos, pose: vue3d.poseAffichee, J, rots: rotationsPose(J, vue3d.poseAffichee) };
  }
  const { J, rots } = vue3d.vieCache, sec = t / 1000;
  const souffle = (1 - Math.cos((2 * Math.PI * sec) / 4.8)) / 2, bal = Math.sin((2 * Math.PI * sec) / 9.5), tete = Math.sin((2 * Math.PI * sec) / 13 + 1);
  const r = rots.map((q) => q.clone()), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const tourner = (n, axe, deg) => r[I(n)].multiply(new THREE.Quaternion().setFromAxisAngle(axe, (deg * Math.PI) / 180));
  tourner("spine_02", X, -0.7 * souffle); tourner("spine_03", X, -1 * souffle); tourner("neck_01", X, 1.5 * souffle);
  tourner("clavicle_l", Z, 1.2 * souffle); tourner("clavicle_r", Z, -1.2 * souffle);
  tourner("pelvis", Z, 0.35 * bal); tourner("spine_01", Z, -0.3 * bal); tourner("head", Y, 1.8 * tete);
  // Mouvements minuscules : les normales d'avant restent justes, inutile de les recalculer.
  geo.attributes.position.array.set(habiller(repos, matricesOs(J, r), J));
  geo.attributes.position.needsUpdate = true;
  dessiner();
}

// ---------------- L'ASPECT ----------------
// Choisi par l'utilisateur, gardé sur l'appareil.
const LS_APPARENCE = "sport_apparence";
const TEINTS = [[226, 182, 156], [207, 160, 131], [188, 138, 112], [148, 100, 74], [98, 64, 48]];
const CHEVEUX = [[0.012, 0.008, 0.006], [0.055, 0.028, 0.012], [0.16, 0.08, 0.028], [0.50, 0.33, 0.13]];
const COUPES = { rase: 0, court: 0.05, volume: 0.22 }; // épaisseur en décimètres
const apparence = () => ({ teint: 2, coupe: "court", couleur: 0, ...getLS(LS_APPARENCE, {}) });

// Accentue les sillons (abdos, pectoraux, bras) d'autant plus qu'il y a du muscle et peu de gras.
function dessinerMuscles(geo, compo) {
  const force = borne(0.35 + 0.65 * compo.m, 0, 1) * borne(1 - (compo.gras - 12) / 22, 0, 1);
  if (!force) return;
  const pos = geo.attributes.position.array, nor = geo.attributes.normal.array, ao = geo.attributes.ao.array;
  const idx = vue3d.modele.indices, repos = geo.attributes.repos.array, n = ao.length;
  const somme = new Float32Array(n * 3), nombre = new Uint16Array(n);
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e], b = idx[t + (e + 1) % 3];
      for (let j = 0; j < 3; j++) { somme[a * 3 + j] += pos[b * 3 + j]; somme[b * 3 + j] += pos[a * 3 + j]; }
      nombre[a]++; nombre[b]++;
    }
  }
  let creux = new Float32Array(n);
  for (let v = 0; v < n; v++) {
    for (let j = 0; j < 3; j++) creux[v] += (somme[v * 3 + j] / nombre[v] - pos[v * 3 + j]) * nor[v * 3 + j];
  }
  // Deux passes de lissage : des sillons larges, pas le bruit du maillage.
  for (let passe = 0; passe < 2; passe++) {
    const total = Float32Array.from(creux), k = new Uint16Array(n).fill(1);
    for (let t = 0; t < idx.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = idx[t + e], b = idx[t + (e + 1) % 3];
        total[a] += creux[b]; total[b] += creux[a]; k[a]++; k[b]++;
      }
    }
    creux = total.map((x, v) => x / k[v]);
  }
  for (let v = 0; v < n; v++) {
    if (repos[v * 3 + 1] > 6.6) continue; // pas le visage
    ao[v] = borne(ao[v] * (1 - force * borne(creux[v] * 4.5, -0.1, 0.45)), 0, 1.1);
  }
}
// ---------------- CORPS ESTIMÉS : DÉBUT, OBJECTIF, FUTUR ----------------
// Combien chaque tour change pour 1 kg (ordre de grandeur courant : environ 1 cm de taille par kg).
const CM_PAR_KG = { taille_cm: 0.9, hanches_cm: 0.6, poitrine_cm: 0.5, cuisse_cm: 0.35, bras_cm: 0.2 };

// Le corps à un autre poids : tes mesures d'aujourd'hui, corrigées de la différence de poids.
function corpsEstime(kg) {
  const { valeurs } = mesuresAffichees(), maintenant = poidsAu($("#mens-date").value || toDateStr()) ?? kg;
  const v = {};
  for (const [k] of MESURES) v[k] = valeurs[k] == null ? null : Math.round((valeurs[k] - CM_PAR_KG[k] * (maintenant - kg)) * 10) / 10;
  return { valeurs: v, compo: composition(v.taille_cm, kg), kg };
}

// Le corps de la première pesée : les vraies mesures si elles datent de cette époque, sinon estimées.
function corpsDebut() {
  const p0 = state.poidsHistorique[0];
  if (!p0) return null;
  const kg = poidsAu(p0.date), m0 = mensurations.find((x) => x.taille_cm != null);
  if (m0 && Math.abs(joursEntre(p0.date, m0.date)) <= 14) {
    const { debut } = mesuresAffichees();
    return { valeurs: debut, compo: composition(debut.taille_cm, kg), kg, date: p0.date };
  }
  return { ...corpsEstime(kg), date: p0.date };
}

// Poids prévu dans `jours` jours au rythme des 3 dernières semaines, sans passer sous l'objectif.
function poidsFutur(jours) {
  const h = state.poidsHistorique, maintenant = dernierPoids();
  if (!maintenant || h.length < 3) return maintenant;
  const recent = h.filter((p) => joursEntre(p.date, toDateStr()) <= 21);
  const { pente } = tendancePoids(recent.length >= 3 ? recent : h);
  if (!(pente < 0)) return maintenant;
  const objectif = poidsObjectif();
  return Math.max(objectif && objectif < maintenant ? objectif : 0, maintenant + pente * jours);
}

const formeDe = (c) => poser(positions(ajuster(c.valeurs, c.compo), c.compo));

// ---------------- AVANT, MAINTENANT, APRÈS ----------------
// Des corps calculés de la première pesée à aujourd'hui, puis dans 1 et 3 mois au rythme actuel ;
// le curseur glisse de l'un à l'autre.
const ETAPES_TEMPS = 5, FUTUR = [30, 90];

function mesuresAu(date) {
  const valeurs = {};
  for (const [k] of MESURES) {
    const avant = mensurations.filter((m) => m[k] != null && m.date <= date).pop();
    valeurs[k] = avant ? Number(avant[k]) : null;
  }
  return valeurs;
}

function etapesTemps() {
  const debut = state.poidsHistorique[0]?.date, fin = toDateStr();
  if (!debut || !dernierPoids()) return null;
  const jours = joursEntre(debut, fin);
  const passe = jours >= 14 ? Array.from({ length: ETAPES_TEMPS }, (_, i) => decaleJours(debut, Math.round((jours * i) / (ETAPES_TEMPS - 1)))) : [fin];
  return { dates: [...passe, ...FUTUR.map((j) => decaleJours(fin, j))], present: passe.length - 1 };
}

function preparerTemps() {
  if (vue3d.temps) return vue3d.temps;
  const etapes = etapesTemps();
  if (!etapes) return null;
  const aMesure = mesuresAffichees().valeurs.taille_cm != null;
  const formes = etapes.dates.map((d, i) => {
    if (i === etapes.present) return vue3d.corps.geometry.attributes.position.array.slice(); // aujourd'hui : le corps affiché
    if (i > etapes.present) return formeDe(corpsEstime(poidsFutur(joursEntre(toDateStr(), d))));
    const valeurs = mesuresAu(d);
    // Avant la première mesure, on part des mesures d'aujourd'hui corrigées du poids : pas de saut entre deux méthodes.
    return formeDe(valeurs.taille_cm == null && aMesure ? corpsEstime(poidsAu(d)) : { valeurs, compo: composition(valeurs.taille_cm, poidsAu(d)) });
  });
  return (vue3d.temps = { ...etapes, formes });
}

function voyager(valeur) {
  const temps = preparerTemps();
  if (!temps) return;
  const { dates, formes, present } = temps, x = valeur / 100, i = Math.min(dates.length - 2, Math.floor(x)), f = x - i;
  const a = formes[i], b = formes[i + 1], geo = vue3d.corps.geometry, pos = geo.attributes.position;
  for (let n = 0; n < a.length; n++) pos.array[n] = a[n] + (b[n] - a[n]) * f;
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const date = decaleJours(dates[i], Math.round(joursEntre(dates[i], dates[i + 1]) * f));
  const ici = Math.abs(x - present) < 0.01, futur = x > present, jours = joursEntre(toDateStr(), date);
  const kg = futur ? poidsFutur(jours) : poidsAu(date);
  $("#corps3d-temps-date").textContent = ici ? "Aujourd'hui"
    : futur ? `Dans ${jours < 45 ? pluriel(jours, "jour") : `${Math.round(jours / 30)} mois`} (estimé)` : formatDate(date);
  $("#corps3d-temps-poids").textContent = kg ? `${fmtKg(kg)} kg` : "";
  $("#corps3d").classList.toggle("passe", !ici);
  for (const o of vue3d.anneaux) o.visible = ici;
  dessiner();
}

// ---------------- MUSCLES TRAVAILLÉS ----------------
const ZONES = ["", "pecs", "abdos", "obliques", "dos", "trapezes", "lombaires", "epaules", "biceps", "triceps", "avant_bras", "quadriceps", "ischios", "mollets", "fessiers"];
const NOMS_ZONES = {
  pecs: "Pectoraux", abdos: "Abdos", obliques: "Obliques", dos: "Dorsaux", trapezes: "Trapèzes", lombaires: "Lombaires",
  epaules: "Épaules", biceps: "Biceps", triceps: "Triceps", avant_bras: "Avant-bras",
  quadriceps: "Quadriceps", ischios: "Ischios", mollets: "Mollets", fessiers: "Fessiers",
};
const SERIES_PLEINES = 10; // séries dans la semaine pour qu'un muscle brille à fond
// Ce que travaille une série, selon le groupe de l'exercice : le muscle visé, et en partie ses voisins.
const REPARTITION = {
  pecs: { pecs: 1, triceps: 0.5, epaules: 0.5 },
  dos: { dos: 1, trapezes: 0.5, lombaires: 0.3, biceps: 0.5, avant_bras: 0.5 },
  epaules: { epaules: 1, triceps: 0.3, trapezes: 0.3 },
  abdos: { abdos: 1, obliques: 0.6 },
  jambes: { quadriceps: 1, ischios: 0.6, fessiers: 0.5, mollets: 0.3 },
  fessiers: { fessiers: 1, ischios: 0.5, quadriceps: 0.3 },
  bras: { biceps: 1, triceps: 1, avant_bras: 0.4 },
  biceps: { biceps: 1, avant_bras: 0.5 }, triceps: { triceps: 1 }, avant_bras: { avant_bras: 1 },
};
// Certains noms d'exercices disent plus précisément ce qui travaille.
const MOTS_EXERCICES = [
  [/mollet|calf/i, { mollets: 1 }],
  [/soulev|deadlift|good ?morning|hyperext|lombaire/i, { lombaires: 1, ischios: 0.7, fessiers: 0.6, trapezes: 0.3, avant_bras: 0.3 }],
  [/shrug|haussement/i, { trapezes: 1 }],
  [/oblique|russian|twist/i, { obliques: 1, abdos: 0.4 }],
  [/leg ?curl|ischio/i, { ischios: 1 }],
  [/leg ?ext|quadri/i, { quadriceps: 1 }],
  [/hip ?thrust|fessier/i, { fessiers: 1, ischios: 0.4 }],
];

function repartition(exo) {
  for (const [motif, r] of MOTS_EXERCICES) if (motif.test(exo?.nom || "")) return r;
  if (exo?.groupe_musculaire === "full_body") return Object.fromEntries(ZONES.slice(1).map((z) => [z, 0.3]));
  return REPARTITION[exo?.groupe_musculaire] || {};
}

// Zone de chaque sommet, d'après la pose de repos : l'os qui le porte, les articulations du squelette
// (épaule, cou, colonne, hanche, genou) et le côté (face, dos ou flanc) vers lequel il regarde.
function zonesDuCorps(sexe) {
  vue3d.zones ||= {};
  if (vue3d.zones[sexe]) return vue3d.zones[sexe];
  const m = vue3d.modele, s = m.squelette, ech = m.entete.echelle, n = m.bras.length;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(m.formes[sexe].base, (x) => x / ech), 3));
  geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
  geo.computeVertexNormals();
  const p = geo.attributes.position.array, nor = geo.attributes.normal.array;
  const J = articulations(p), noms = s.articulations.map((a) => a.n);
  const j = (k) => J[noms.indexOf(`joint-${k}`)];
  const cou = j("neck"), epaule = j("l-shoulder"), coude = j("l-elbow"), poignet = j("l-hand");
  const dos1 = j("spine-1"), dos2 = j("spine-2"), dos4 = j("spine-4"), bassin = j("pelvis");
  const hanche = j("l-upper-leg"), genou = j("l-knee"), cheville = j("l-ankle");
  const os = s.os.map((o) => o.n.replace(/_[lr]$/, ""));
  const brasL = epaule.distanceTo(coude), avantL = coude.distanceTo(poignet), cuisseL = hanche.y - genou.y;
  const largeur = epaule.x;                      // de l'axe du corps à l'épaule
  const basPecs = epaule.y - 0.62 * (epaule.y - dos2.y); // pli sous les pectoraux
  const pointeTrap = dos2.y + 0.15 * (dos1.y - dos2.y);  // bas du losange des trapèzes
  const plafondTrap = cou.y + 0.45 * (j("head").y - cou.y);
  const pliFesse = hanche.y - 0.22 * cuisseL;
  const zone = new Uint8Array(n), q = new THREE.Vector3();
  for (let v = 0; v < n; v++) {
    if (m.yeux[v]) continue;
    // L'os qui porte le plus ce sommet.
    let meilleur = 0, b = 0;
    for (let k = 0; k < 4; k++) if (s.peauPoids[v * 4 + k] > meilleur) { meilleur = s.peauPoids[v * 4 + k]; b = s.peauOs[v * 4 + k]; }
    const nomOs = os[b];
    const x = Math.abs(p[v * 3]), y = p[v * 3 + 1];
    const nx = Math.abs(nor[v * 3]), ny = nor[v * 3 + 1], nz = nor[v * 3 + 2];
    const devant = nz > 0.15, derriere = nz < -0.15, flanc = !devant && !derriere;
    q.set(x, y, p[v * 3 + 2]);
    let z = "";
    if (nomOs === "upperarm") {
      const t = q.clone().sub(epaule).dot(coude.clone().sub(epaule)) / (brasL * brasL);
      z = t < 0.32 ? "epaules" : nz >= 0 ? "biceps" : "triceps";
    } else if (nomOs === "lowerarm") {
      const t = q.clone().sub(coude).dot(poignet.clone().sub(coude)) / (avantL * avantL);
      z = t < 0.85 ? "avant_bras" : "";
    } else if (/^(hand|thumb|index|middle|ring|pinky|foot|ball)/.test(nomOs)) z = "";
    else if (nomOs === "head") z = y < plafondTrap && nz < -0.2 ? "trapezes" : "";
    else if (nomOs === "neck") z = y < plafondTrap && (nz < 0.1 || ny > 0.4) ? "trapezes" : "";
    else if (nomOs === "thigh") {
      if (derriere || (flanc && x > hanche.x)) z = y > pliFesse && x > 0.25 * largeur ? "fessiers" : y > genou.y + 0.12 * cuisseL ? "ischios" : "";
      else z = y > genou.y + 0.08 * cuisseL && y < hanche.y - 0.05 * cuisseL ? "quadriceps" : "";
    } else if (nomOs === "calf") z = nz < 0.25 && y > cheville.y + 0.15 * (genou.y - cheville.y) && y < genou.y - 0.05 * cuisseL ? "mollets" : "";
    else {
      // Tronc : clavicule, colonne, bassin.
      if (y > epaule.y + 0.02 && (devant ? y > cou.y - 0.35 * (cou.y - epaule.y) || x > 0.25 * largeur : true)) {
        // Dessus des épaules : trapèzes près du cou, deltoïdes au bout.
        z = x > 0.8 * largeur ? "epaules" : devant && y < cou.y - 0.5 * (cou.y - epaule.y) && ny < 0.45 ? "pecs" : "trapezes";
      } else if (devant) {
        if (y > basPecs) z = x > 0.86 * largeur ? "epaules" : "pecs";
        else if (y > hanche.y + 0.25 * (bassin.y - hanche.y + 0.6)) z = x > 0.48 * largeur ? "obliques" : "abdos";
        else z = "";
      } else if (flanc) {
        if (y > basPecs + 0.1) z = x > 0.86 * largeur && y > epaule.y - 0.35 ? "epaules" : "dos";
        else if (y > bassin.y + 0.2) z = "obliques";
        else z = y > pliFesse ? "fessiers" : "";
      } else {
        // Dos : losange des trapèzes, grands dorsaux, lombaires, fessiers.
        const demi = 0.7 * largeur * Math.min(1, Math.max(0, (y - pointeTrap) / (epaule.y - pointeTrap)));
        if (y > epaule.y - 0.5 && x > 0.8 * largeur) z = "epaules";
        else if (y > pointeTrap && x < demi + 0.12) z = "trapezes";
        else if (y > dos4.y + 0.35 * (dos2.y - dos4.y)) z = x < 0.32 * largeur && y < dos2.y ? "lombaires" : "dos";
        else if (y > bassin.y + 0.15) z = x < 0.45 * largeur ? "lombaires" : "obliques";
        else z = y > pliFesse ? "fessiers" : "";
      }
    }
    zone[v] = ZONES.indexOf(z);
  }
  geo.dispose();
  return (vue3d.zones[sexe] = zone);
}

// Séries des 7 derniers jours par muscle (voisins compris), et les exercices qui les ont faites.
let travailEnCache = null;
async function travailMuscles() {
  const { data } = await sb.from("seances").select("date, series(exercice_id)")
    .eq("user_id", state.user.id).eq("statut", "faite").gte("date", decaleJours(toDateStr(), -6));
  const series = {}, exos = {};
  for (const s of data || []) {
    for (const r of s.series || []) {
      const exo = state.exercices.find((x) => x.id === r.exercice_id);
      for (const [z, k] of Object.entries(repartition(exo))) {
        series[z] = (series[z] || 0) + k;
        if (k >= 0.5) { exos[z] ||= {}; exos[z][exo.nom] = (exos[z][exo.nom] || 0) + 1; }
      }
    }
  }
  return { series, exos };
}

// Éclat de chaque sommet : de 0 à 1 pour un muscle travaillé (1 = le plus travaillé, au moins
// SERIES_PLEINES séries), −1 pour un muscle oublié. Et `bord` marque la limite entre deux muscles.
function eclatMuscles(sexe, travail, indices) {
  const zone = zonesDuCorps(sexe), n = zone.length;
  const plein = Math.max(SERIES_PLEINES, 0.9 * Math.max(0, ...Object.values(travail)));
  let e = Float32Array.from(zone, (z) => (z ? Math.min(1, (travail[ZONES[z]] || 0) / plein) || -1 : 0));
  let bord = new Float32Array(n);
  for (let t = 0; t < indices.length; t += 3) {
    for (let i = 0; i < 3; i++) {
      const a = indices[t + i], b = indices[t + (i + 1) % 3];
      if (zone[a] && zone[b] && zone[a] !== zone[b]) bord[a] = bord[b] = 1;
    }
  }
  // Bords adoucis : chaque sommet prend la moyenne de ses voisins, deux fois.
  for (let passe = 0; passe < 2; passe++) {
    const total = Float32Array.from(e), k = new Uint16Array(n).fill(1);
    for (let t = 0; t < indices.length; t += 3) {
      for (let i = 0; i < 3; i++) {
        const a = indices[t + i], b = indices[t + (i + 1) % 3];
        total[a] += e[b]; total[b] += e[a]; k[a]++; k[b]++;
      }
    }
    e = total.map((x, v) => x / k[v]);
    if (!passe) {
      const tb = Float32Array.from(bord);
      for (let t = 0; t < indices.length; t += 3) {
        for (let i = 0; i < 3; i++) { const a = indices[t + i], b = indices[t + (i + 1) % 3]; tb[a] += bord[b]; tb[b] += bord[a]; }
      }
      bord = tb.map((x, v) => x / k[v]);
    }
  }
  return { e, bord };
}

function legendeMuscles(travail) {
  const series = (z) => Math.round(travail[z] || 0);
  const faits = Object.keys(NOMS_ZONES).filter((z) => series(z) > 0).sort((a, b) => series(b) - series(a));
  const oublies = Object.keys(NOMS_ZONES).filter((z) => !series(z));
  $("#corps3d-muscles-liste").innerHTML = faits.map((z) => `<li><span><button type="button" class="fm-lien" data-fiche="${z}">${NOMS_ZONES[z]}</button></span>
      <i style="--part:${Math.min(1, series(z) / SERIES_PLEINES)}"></i><b>${series(z)} série${series(z) > 1 ? "s" : ""}</b></li>`).join("") +
    (oublies.length ? `<li class="oublie"><span>Pas travaillés cette semaine : ${oublies.map((z) => NOMS_ZONES[z].toLowerCase()).join(", ")}</span></li>` : "") +
    (faits.length ? "" : `<li class="oublie"><span>Aucune séance ces 7 derniers jours.</span></li>`);
}

// Les muscles s'allument progressivement.
function allumer() {
  const debut = performance.now();
  const pas = (t) => {
    vue3d.montre.value = Math.min(1, Math.max(0, t - debut) / 900) ** 0.6;
    dessiner();
    if (vue3d.montre.value < 1) requestAnimationFrame(pas);
  };
  requestAnimationFrame(pas);
}

// Moyenne de chaque sommet avec ses voisins, `passes` fois : des taches douces, pas le bruit du maillage.
function lisser(valeurs, indices, passes) {
  let e = valeurs;
  for (let passe = 0; passe < passes; passe++) {
    const total = Float32Array.from(e), k = new Uint16Array(e.length).fill(1);
    for (let t = 0; t < indices.length; t += 3) {
      for (let i = 0; i < 3; i++) {
        const a = indices[t + i], b = indices[t + (i + 1) % 3];
        total[a] += e[b]; total[b] += e[a]; k[a]++; k[b]++;
      }
    }
    e = total.map((x, v) => x / k[v]);
  }
  return e;
}

// ---------------- OÙ TU AS PERDU ----------------
// Épaisseur perdue en chaque point depuis la première pesée, mesurée le long de la peau (cm).
const GROUPES_PERTE = [["Ventre", ["abdos", "obliques"]], ["Hanches, fessiers", ["fessiers", "lombaires"]], ["Cuisses", ["quadriceps", "ischios"]],
  ["Poitrine", ["pecs"]], ["Dos", ["dos", "trapezes"]], ["Bras, épaules", ["biceps", "triceps", "avant_bras", "epaules"]], ["Mollets", ["mollets"]]];
const PERTE_PLEINE = 1; // cm d'épaisseur (de chaque côté) pour la couleur la plus vive

function pertes(geo, debut) {
  const zone = zonesDuCorps(profil3d().sexe), avant = formeDe(debut);
  const ici = geo.attributes.position.array, nor = geo.attributes.normal.array;
  let d = new Float32Array(zone.length);
  for (let v = 0; v < zone.length; v++) {
    if (!zone[v]) continue;
    for (let j = 0; j < 3; j++) d[v] += (avant[v * 3 + j] - ici[v * 3 + j]) * nor[v * 3 + j];
  }
  d = lisser(d, vue3d.modele.indices, 2);
  const parGroupe = GROUPES_PERTE.map(([nom, zones]) => {
    const dans = zones.map((z) => ZONES.indexOf(z));
    let s = 0, n = 0;
    for (let v = 0; v < zone.length; v++) if (dans.includes(zone[v])) { s += d[v]; n++; }
    return [nom, n ? s / n : 0];
  });
  return { e: d.map((x, v) => (zone[v] && Math.abs(x) > 0.05 ? borne(x / PERTE_PLEINE, -1, 1) : 0)), parGroupe };
}

function legendePerte(parGroupe, debut) {
  const tries = parGroupe.filter(([, cm]) => Math.abs(cm) >= 0.1).sort((a, b) => b[1] - a[1]);
  $("#corps3d-muscles-liste").innerHTML = tries.map(([nom, cm]) => `<li class="${cm < 0 ? "pris" : ""}"><span>${nom}</span>
      <i style="--part:${Math.min(1, Math.abs(cm) / PERTE_PLEINE)}"></i><b>${cm > 0 ? "−" : "+"}${fmtKg(Math.abs(cm))} cm</b></li>`).join("") +
    `<li class="oublie"><span>${tries.length ? "Épaisseur estimée de chaque côté" : "Pas encore de différence visible"} depuis le ${formatDate(debut.date)} (${fmtKg(debut.kg)} kg).</span></li>`;
}

// ---------------- TOUCHER UNE ZONE ----------------
const MESURE_DE_ZONE = {
  pecs: "poitrine_cm", dos: "poitrine_cm", trapezes: "poitrine_cm", abdos: "taille_cm", obliques: "taille_cm", lombaires: "taille_cm",
  fessiers: "hanches_cm", quadriceps: "cuisse_cm", ischios: "cuisse_cm", epaules: "bras_cm", biceps: "bras_cm", triceps: "bras_cm", avant_bras: "bras_cm",
};
const NOMS_MESURES = { taille_cm: "Tour de taille", hanches_cm: "Tour de hanches", poitrine_cm: "Tour de poitrine", bras_cm: "Tour de bras", cuisse_cm: "Tour de cuisse" };

async function toucher(cx, cy) {
  const z = zoneSous(cx, cy);
  if (!z) return cacherInfo();
  eclairer(z);
  let html;
  if ($("#corps3d-couleur").value === "muscles") {
    travailEnCache ||= travailMuscles();
    const { series, exos } = await travailEnCache;
    const n = Math.round(series[z] || 0);
    const liste = Object.entries(exos[z] || {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
    html = `<b>${NOMS_ZONES[z]}</b><span>${n ? `${pluriel(n, "série")} cette semaine, muscles voisins compris` : "Pas travaillé ces 7 derniers jours"}</span>` +
      (liste.length ? `<ul>${liste.map(([nom, k]) => `<li>${esc(nom)} · ${pluriel(k, "série")}</li>`).join("")}</ul>` : "");
  } else {
    const k = MESURE_DE_ZONE[z];
    const passees = k ? mensurations.filter((m) => m[k] != null) : [];
    const der = passees[passees.length - 1], pre = passees[0];
    const delta = der ? Number(der[k]) - Number(pre[k]) : 0;
    html = `<small>${NOMS_ZONES[z]}</small>` + (!k ? `<b>Pas de mesure suivie ici</b>`
      : !der ? `<b>${NOMS_MESURES[k]}</b><span>Pas encore mesuré.</span><button type="button" class="link-btn" data-mesurer="${k}">Le mesurer</button>`
      : `<b>${NOMS_MESURES[k]} : ${fmtKg(Number(der[k]))} cm</b><span>Mesuré le ${formatDate(der.date)}${passees.length > 1 && Math.abs(delta) >= 0.1
        ? ` · ${delta < 0 ? "−" : "+"}${fmtKg(Math.abs(delta))} cm depuis le ${formatDate(pre.date)}` : ""}</span><button type="button" class="link-btn" data-mesurer="${k}">Nouvelle mesure</button>`);
  }
  const info = $("#corps3d-info");
  html += `<button type="button" class="btn btn-ghost c3d-info-fiche" data-fiche="${z}">Voir le détail du muscle</button>`;
  info.innerHTML = `<button type="button" class="c3d-info-fermer" aria-label="Fermer">✕</button>${html}`;
  info.hidden = false;
}

function cacherInfo() {
  if ($("#corps3d-info").hidden) return;
  $("#corps3d-info").hidden = true;
  eclairer("");
}

// ---------------- SURVOL ET FICHE D'UN MUSCLE ----------------
// À la souris, le muscle sous le pointeur s'éclaire et son nom s'affiche ; un clic ouvre sa fiche :
// séries de la semaine et des 8 dernières, exercices qui le travaillent avec leurs performances.

// Zone sous un point de l'écran ("" si rien).
function zoneSous(cx, cy) {
  const { corps, camera, rendu } = vue3d;
  if (!corps) return "";
  const r = rendu.domElement.getBoundingClientRect();
  const rayon = new THREE.Raycaster();
  rayon.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
  const touche = rayon.intersectObject(corps)[0];
  return (touche && ZONES[zonesDuCorps(profil3d().sexe)[touche.face.a]]) || "";
}

// Masque d'une zone, aux bords adoucis (chaque sommet prend la moyenne de ses voisins, deux fois).
function masqueZone(z) {
  const { sexe } = profil3d(), cle = `${sexe}:${z}`;
  vue3d.masques ||= {};
  if (vue3d.masques[cle]) return vue3d.masques[cle];
  const zone = zonesDuCorps(sexe), i = ZONES.indexOf(z), tri = vue3d.modele.indices;
  let m = Float32Array.from(zone, (k) => (k === i ? 1 : 0));
  for (let passe = 0; passe < 2; passe++) {
    const total = Float32Array.from(m), k = new Uint16Array(m.length).fill(1);
    for (let t = 0; t < tri.length; t += 3) {
      for (let c = 0; c < 3; c++) {
        const a = tri[t + c], b = tri[t + (c + 1) % 3];
        total[a] += m[b]; total[b] += m[a]; k[a]++; k[b]++;
      }
    }
    m = total.map((x, v) => x / k[v]);
  }
  return (vue3d.masques[cle] = m);
}

// Éclaire une zone (attribut « survol » de la peau) et son nom dans la liste.
function eclairer(z) {
  if (vue3d.zoneEclairee === z) return;
  vue3d.zoneEclairee = z;
  for (const b of document.querySelectorAll("#corps3d-noms [data-zone]")) b.classList.toggle("actif", b.dataset.zone === z);
  const attr = vue3d.corps?.geometry.attributes.survol;
  if (!attr) return;
  if (z) attr.array.set(masqueZone(z)); else attr.array.fill(0);
  attr.needsUpdate = true;
  dessiner();
}

function survoler(e) {
  const bulle = $("#corps3d-survol");
  const z = e ? zoneSous(e.clientX, e.clientY) : "";
  eclairer(z);
  $("#corps3d").classList.toggle("sur-muscle", !!z);
  if (!z) { bulle.hidden = true; return; }
  const r = $("#corps3d").getBoundingClientRect();
  bulle.innerHTML = `<b>${NOMS_ZONES[z]}</b><span>Clique pour voir le détail</span>`;
  if (state.user) {
    travailEnCache ||= travailMuscles();
    travailEnCache.then(({ series }) => {
      if (vue3d.zoneEclairee !== z || bulle.hidden) return;
      const n = Math.round(series[z] || 0);
      bulle.querySelector("span").textContent = `${n ? pluriel(n, "série") : "Aucune série"} cette semaine · clique pour le détail`;
    });
  }
  bulle.style.left = `${e.clientX - r.left}px`;
  bulle.style.top = `${e.clientY - r.top}px`;
  bulle.classList.toggle("gauche", e.clientX - r.left > r.width * 0.6);
  bulle.hidden = false;
}

// Séances faites sur un an, avec leurs séries (une seule requête, gardée jusqu'au prochain rafraîchissement).
let historiqueEnCache = null;
async function historiqueMuscu() {
  const { data } = await sb.from("seances").select("date, series(exercice_id, repetitions, poids_kg)")
    .eq("user_id", state.user.id).eq("statut", "faite").gte("date", decaleJours(toDateStr(), -364)).order("date");
  return data || [];
}

const unRM = (kg, reps) => kg * (1 + reps / 30); // Epley, comme la courbe de l'onglet Progrès

// Performances d'un exercice : par séance, la meilleure série (1RM estimé, ou reps si sans charge).
function perfsExercice(seances, id) {
  const jours = [];
  for (const s of seances) {
    let meilleure = null;
    for (const r of s.series || []) {
      if (r.exercice_id !== id) continue;
      const kg = Number(r.poids_kg || 0), reps = Number(r.repetitions || 0), score = kg ? unRM(kg, reps) : reps;
      if (!meilleure || score > meilleure.score) meilleure = { kg, reps, score };
    }
    if (meilleure) jours.push({ date: s.date, ...meilleure });
  }
  if (!jours.length) return null;
  const record = jours.reduce((a, b) => (b.score > a.score ? b : a));
  const dernier = jours[jours.length - 1];
  const depuis = jours.find((j) => joursEntre(j.date, dernier.date) <= 56) || jours[0]; // 8 semaines
  return { jours, record, dernier, depuis, charge: jours.some((j) => j.kg > 0) };
}

const texteSerie = (p) => (p.kg ? `${fmtKg(p.kg)} kg × ${p.reps}` : `${p.reps} rép.`);

async function ouvrirFiche(z) {
  if (!NOMS_ZONES[z]) return;
  const fiche = $("#fiche-muscle"), corps = fiche.querySelector(".fm-corps");
  fiche.querySelector("#fm-titre").textContent = NOMS_ZONES[z];
  corps.innerHTML = `<p class="hint">Chargement…</p>`;
  if (!fiche.open) fiche.showModal();
  historiqueEnCache ||= historiqueMuscu();
  const seances = await historiqueEnCache;

  // Séries par semaine (muscles voisins compris), des 8 dernières semaines.
  const semaines = Array(8).fill(0), aujourdhui = toDateStr();
  let derniere = null;
  for (const s of seances) {
    const age = Math.floor(joursEntre(s.date, aujourdhui) / 7);
    for (const r of s.series || []) {
      const k = repartition(state.exercices.find((x) => x.id === r.exercice_id))[z] || 0;
      if (!k) continue;
      if (age < 8) semaines[7 - age] += k;
      if (k >= 0.5) derniere = s.date;
    }
  }
  const cetteSemaine = Math.round(semaines[7]), haut = Math.max(SERIES_PLEINES, ...semaines);
  const barres = semaines.map((n, i) => `<span style="--h:${n / haut}" title="${Math.round(n)} séries"><i></i><small>${i === 7 ? "cette sem." : `−${7 - i}`}</small></span>`).join("");

  // Exercices qui le travaillent directement, puis ceux qui l'aident.
  const directs = [], aides = [];
  for (const exo of state.exercices) {
    const k = repartition(exo)[z] || 0;
    if (k >= 0.5) directs.push(exo);
    else if (k > 0) aides.push(exo);
  }
  const lignes = directs.map((exo) => ({ exo, p: perfsExercice(seances, exo.id) }))
    .sort((a, b) => (b.p?.dernier.date || "").localeCompare(a.p?.dernier.date || "") || a.exo.nom.localeCompare(b.exo.nom));
  const faits = lignes.filter((l) => l.p), jamais = lignes.filter((l) => !l.p);
  const courbe = (id) => ($(`#force-exercice option[value="${id}"]`) ? `<button type="button" class="link-btn" data-courbe="${id}">Courbe</button>` : "");
  const carte = ({ exo, p }) => {
    const ecart = p.charge ? p.dernier.score - p.depuis.score : p.dernier.reps - p.depuis.reps;
    const tendance = p.jours.length < 2 || p.depuis === p.dernier ? ""
      : Math.abs(ecart) < 0.5 ? `<em class="fm-stable">stable sur 8 sem.</em>`
      : `<em class="${ecart > 0 ? "fm-hausse" : "fm-baisse"}">${ecart > 0 ? "+" : "−"}${p.charge ? `${fmtKg(Math.abs(ecart))} kg` : `${Math.round(Math.abs(ecart))} rép.`} en 8 sem.</em>`;
    return `<li class="fm-exo">
      <div class="fm-exo-tete"><b>${esc(exo.nom)}</b>${courbe(exo.id)}</div>
      <dl>
        <div><dt>Dernière fois</dt><dd>${texteSerie(p.dernier)} <small>${formatDate(p.dernier.date)}</small></dd></div>
        <div><dt>Record</dt><dd>${texteSerie(p.record)}${p.charge ? ` <small>≈ ${fmtKg(Math.round(p.record.score))} kg max</small>` : ""}</dd></div>
        <div><dt>Séances</dt><dd>${p.jours.length} ${tendance}</dd></div>
      </dl></li>`;
  };

  // Mesure liée (tour de bras, de cuisse…).
  const k = MESURE_DE_ZONE[z], passees = k ? mensurations.filter((m) => m[k] != null) : [];
  const mesure = !k ? "" : passees.length
    ? `<p class="fm-mesure">${NOMS_MESURES[k]} : <b>${fmtKg(Number(passees.at(-1)[k]))} cm</b> <small>le ${formatDate(passees.at(-1).date)}</small>
        <button type="button" class="link-btn" data-mesurer="${k}">Nouvelle mesure</button></p>`
    : `<p class="fm-mesure">${NOMS_MESURES[k]} : pas encore mesuré. <button type="button" class="link-btn" data-mesurer="${k}">Le mesurer</button></p>`;

  corps.innerHTML = `
    <div class="fm-chiffres">
      <div><b>${cetteSemaine}</b><span>${cetteSemaine > 1 ? "séries" : "série"} cette semaine</span></div>
      <div><b>${derniere ? (joursEntre(derniere, aujourdhui) === 0 ? "auj." : `${joursEntre(derniere, aujourdhui)} j`) : "—"}</b><span>${derniere ? "depuis la dernière fois" : "pas visé depuis 1 an"}</span></div>
    </div>
    <div class="fm-semaines" aria-label="Séries par semaine sur 8 semaines">${barres}<b class="fm-repere" style="--h:${SERIES_PLEINES / haut}">${SERIES_PLEINES}</b></div>
    <p class="hint">Muscles voisins comptés à moitié. Repère : ${SERIES_PLEINES} séries par semaine.</p>
    ${mesure}
    <h3 class="fm-sous">Exercices</h3>
    ${faits.length ? `<ul class="fm-liste">${faits.map(carte).join("")}</ul>` : directs.length ? `<p class="hint">Aucun exercice fait pour ce muscle depuis un an.</p>` : ""}
    ${jamais.length ? `<details class="fm-plus"><summary>Jamais faits (${jamais.length})</summary><p>${jamais.map((l) => esc(l.exo.nom)).join(", ")}</p></details>` : ""}
    ${aides.length ? `<details class="fm-plus"><summary>L'aident aussi (${aides.length})</summary><p>${aides.map((e) => esc(e.nom)).join(", ")}</p></details>` : ""}
    ${directs.length ? "" : `<p class="hint">Aucun exercice de ta liste ne vise ce muscle.</p>`}`;
}

$("#fiche-muscle").addEventListener("click", (e) => {
  const fiche = $("#fiche-muscle");
  if (e.target === fiche || e.target.closest(".fm-fermer")) return fiche.close();
  const id = e.target.closest("[data-courbe]")?.dataset.courbe;
  if (id) {
    fiche.close();
    goToTab("force");
    $("#force-exercice").value = id;
    $("#force-exercice").dispatchEvent(new Event("change"));
    return;
  }
  const k = e.target.closest("[data-mesurer]")?.dataset.mesurer;
  if (k) {
    fiche.close();
    const champ = $(`#mens-${k}`);
    champ.scrollIntoView({ block: "center", behavior: "smooth" });
    champ.focus({ preventScroll: true });
  }
});

function geometrie(pos) {
  const m = vue3d.modele, { sexe } = profil3d(), n = pos.length / 3;
  const geo = new THREE.BufferGeometry();
  const couleurs = new Float32Array(n * 3), c = new THREE.Color();
  for (let v = 0; v < n; v++) {
    c.setRGB(m.couleurs[v * 3] / 255, m.couleurs[v * 3 + 1] / 255, m.couleurs[v * 3 + 2] / 255, THREE.SRGBColorSpace);
    c.toArray(couleurs, v * 3);
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(couleurs, 3));
  // Position « au repos » : les vêtements, les cheveux et les yeux y sont dessinés au pixel près.
  geo.setAttribute("repos", new THREE.BufferAttribute(Float32Array.from(m.formes[sexe].base, (x) => x / m.entete.echelle), 3));
  geo.setAttribute("oeil", new THREE.BufferAttribute(Float32Array.from(m.yeux), 1));
  geo.setAttribute("bras", new THREE.BufferAttribute(Float32Array.from(m.bras, (x) => x / 255), 1));
  geo.setAttribute("ao", new THREE.BufferAttribute(Float32Array.from(m.formes[sexe].ao, (x) => x / 255), 1));
  geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
  geo.computeVertexNormals();
  return geo;
}

function peau() {
  const { sexe } = profil3d(), base = vue3d.modele.formes[sexe].base, ech = vue3d.modele.entete.echelle;
  let bas = Infinity, haut = -Infinity;
  for (let v = 1; v < base.length; v += 3) { bas = Math.min(bas, base[v] / ech); haut = Math.max(haut, base[v] / ech); }
  const materiau = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.56, metalness: 0, envMapIntensity: 0.55 });
  const a = apparence(), lin = (c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
  const clair = lin(TEINTS[a.teint] || TEINTS[2]), reference = lin(TEINTS[2]);
  const teint = new THREE.Vector3(clair.r / reference.r, clair.g / reference.g, clair.b / reference.b);
  const cheveux = new THREE.Vector3(...(CHEVEUX[a.couleur] || CHEVEUX[0]));
  materiau.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uBas: { value: bas }, uHaut: { value: haut }, uFemme: { value: sexe === "femme" ? 1 : 0 },
      uTeint: { value: teint }, uCheveux: { value: cheveux }, uEpais: { value: COUPES[a.coupe] ?? COUPES.court },
      uCm: { value: (Number(state.profil?.taille_cm) || 175) / (haut - bas) }, uMontre: vue3d.montre, uMode: vue3d.modeCouleur });
    s.vertexShader = "attribute vec3 repos; attribute float oeil; attribute float bras; attribute float ao; attribute float eclat; attribute float bord; attribute float survol; varying vec3 vRepos; varying float vOeil; varying float vBras; varying float vAo; varying float vEclat; varying float vBord; varying float vSurvol;\n" +
      s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vRepos = repos; vOeil = oeil; vBras = bras; vAo = ao; vEclat = eclat; vBord = bord; vSurvol = survol;
      {
        // La chevelure prend du volume en poussant le crâne le long de sa normale.
        float ligne = uHaut - 0.50 - clamp((1.1 - repos.z) / 1.6, 0.0, 1.0) * (1.35 + uFemme * 0.9);
        float oreille = smoothstep(0.55, 0.68, abs(repos.x)) * smoothstep(-0.45, 0.0, repos.z) * (1.0 - smoothstep(uHaut - 0.95, uHaut - 0.62, repos.y));
        if (oeil < 0.5 && abs(repos.x) < 1.2)
          transformed += objectNormal * smoothstep(0.0, 0.85, repos.y - ligne) * (1.0 - oreille) * uEpais * uCm;
      }`);
    s.vertexShader = "uniform float uHaut; uniform float uFemme; uniform float uEpais; uniform float uCm;\n" + s.vertexShader;
    s.fragmentShader = `uniform float uBas; uniform float uHaut; uniform float uFemme; uniform vec3 uTeint; uniform vec3 uCheveux; uniform float uMontre; uniform float uMode; varying vec3 vRepos; varying float vOeil; varying float vBras; varying float vAo; varying float vEclat; varying float vBord; varying float vSurvol;
      float grain(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
      float bruit(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float a = mix(grain(i), grain(i + vec3(1, 0, 0)), f.x), b = mix(grain(i + vec3(0, 1, 0)), grain(i + vec3(1, 1, 0)), f.x);
        float c = mix(grain(i + vec3(0, 0, 1)), grain(i + vec3(1, 0, 1)), f.x), d = mix(grain(i + vec3(0, 1, 1)), grain(i + vec3(1, 1, 1)), f.x);
        return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
      }
      float habit = 0.0;
      float oeilPeint = 0.0;
      float chaud = 0.0;\n` + s.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      {
        vec3 p = vRepos;
        float f = (p.y - uBas) / (uHaut - uBas);
        float yeux = uBas + (uHaut - uBas) * 0.937;
        diffuseColor.rgb *= uTeint;
        // Teint inégal : plaques rosées et brunes à deux échelles.
        float tache = bruit(p * 3.1) - 0.5, detail = bruit(p * 11.0) - 0.5;
        diffuseColor.rgb *= 1.0 + vec3(0.16, 0.02, -0.02) * tache + vec3(0.09, 0.07, 0.06) * detail;
        if (f > 0.86 && vOeil < 0.5) {
          float rouge = clamp((diffuseColor.r - diffuseColor.g) / max(diffuseColor.r, 0.01) - 0.38, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.45, 0.42, 0.13))) * vec3(1.12, 0.86, 0.76), rouge * 1.6);
          float joue = (1.0 - smoothstep(0.12, 0.30, abs(abs(p.x) - 0.42))) * (1.0 - smoothstep(0.10, 0.28, abs(p.y - (yeux - 0.32)))) * step(0.85, p.z);
          float nez = (1.0 - smoothstep(0.0, 0.12, abs(p.x))) * smoothstep(1.15, 1.35, p.z);
          diffuseColor.rgb *= 1.0 + vec3(0.07, -0.015, -0.02) * (joue + nez);
        }
        if (vOeil > 0.5) {
          oeilPeint = 1.0;
          float r = distance(vec2(abs(p.x), p.y), vec2(0.293, yeux + uFemme * (p.y - yeux)));
          diffuseColor.rgb = r < 0.032 ? vec3(0.004) : r < 0.072 ? vec3(0.045, 0.022, 0.012) : vec3(0.55, 0.50, 0.47);
        } else {
          float ligne = uHaut - 0.50 - clamp((1.1 - p.z) / 1.6, 0.0, 1.0) * (1.35 + uFemme * 0.9);
          // Le tour de l'oreille se dégage en douceur, comme une coupe faite au sabot.
          float mi = 0.06 * (bruit(p * 18.0) - 0.5);
          float oreille = smoothstep(0.55, 0.68, abs(p.x)) * smoothstep(-0.45 + mi, 0.0 + mi, p.z) * (1.0 - smoothstep(uHaut - 0.95, uHaut - 0.62, p.y + mi));
          // Cheveux courts, bord estompé mèche à mèche, plus clairsemés en bas (dégradé).
          float cheveux = smoothstep(-0.09, 0.10, p.y - ligne + 0.07 * (bruit(p * 22.0) - 0.5)) * (1.0 - oreille);
          cheveux *= mix(0.55 + 0.45 * smoothstep(0.0, 0.5, p.y - ligne), 1.0, uFemme);
          if (abs(p.x) < 1.2 && cheveux > 0.0) {
            diffuseColor.rgb = mix(diffuseColor.rgb, uCheveux * (0.6 + 0.8 * bruit(p * 45.0)), cheveux);
            habit = max(habit, cheveux);
          }
          // Sourcils : un arc fin au-dessus de chaque œil.
          float x = abs(p.x), arc = yeux + 0.215 - 0.9 * (x - 0.34) * (x - 0.34);
          float sourcil = (1.0 - smoothstep(0.018, 0.052, abs(p.y - arc))) * smoothstep(0.09, 0.16, x) * (1.0 - smoothstep(0.46, 0.58, x)) * step(1.05, p.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, uCheveux * 1.3, sourcil * (0.55 + 0.4 * bruit(p * 60.0)));
          bool membre = vBras > 0.45;
          bool culotte = uFemme < 0.5 ? (f > 0.40 && f < 0.565) : (f > 0.455 && f < 0.55);
          bool haut = uFemme > 0.5 && f > 0.70 && f < 0.775;
          if (!membre && (culotte || haut)) {
            habit = 1.0;
            diffuseColor.rgb = vec3(0.012, 0.018, 0.020) * (0.85 + 0.3 * grain(p * 70.0));
            if (uFemme < 0.5 && f > 0.548) diffuseColor.rgb = vec3(0.035, 0.05, 0.05);
          }
        }
        // Creux ombrés : la peau y vire au brun rouge plutôt qu'au gris.
        float ombre = oeilPeint > 0.5 ? mix(1.0, vAo, 0.45) : vAo;
        diffuseColor.rgb *= mix(vec3(0.34, 0.19, 0.16), vec3(1.0), smoothstep(0.05, 0.95, ombre));
        // Muscles travaillés en orange vif, muscles oubliés en bleu froid.
        chaud = clamp(vEclat, 0.0, 1.0) * uMontre;
        float froid = clamp(-vEclat, 0.0, 1.0) * uMontre;
        float gris = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
        // Du jaune (un peu travaillé) au rouge (le plus travaillé), creux des muscles gardés.
        vec3 feu = mix(vec3(1.0, 0.68, 0.16), vec3(0.92, 0.10, 0.04), smoothstep(0.25, 1.0, chaud));
        // Carte de la perte : du vert pâle (un peu fondu) au vert vif (le plus fondu).
        feu = mix(feu, mix(vec3(0.60, 0.95, 0.78), vec3(0.08, 0.78, 0.52), smoothstep(0.25, 1.0, chaud)), uMode);
        diffuseColor.rgb = mix(diffuseColor.rgb, feu * (0.45 + 0.55 * vAo), smoothstep(0.08, 0.4, chaud) * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.30, 0.45, 0.70) * (0.5 + gris), vec3(1.0, 0.45, 0.12) * (0.4 + gris), uMode), froid * 0.6);
        diffuseColor.rgb *= 1.0 - smoothstep(0.15, 0.6, vBord) * 0.6 * uMontre * step(0.02, abs(vEclat));
        chaud *= vAo * (1.0 - smoothstep(0.15, 0.6, vBord));
      }`).replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      totalEmissiveRadiance += mix(mix(vec3(1.0, 0.6, 0.1), vec3(1.0, 0.12, 0.02), chaud), vec3(0.1, 0.9, 0.6), uMode) * chaud * chaud * 0.6;
      {
        // Muscle choisi : voile vert, plus un lisere sur ses bords (lisible même sur un petit écran).
        float choisi = smoothstep(0.08, 0.85, vSurvol);
        float lisere = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.5);
        totalEmissiveRadiance += vec3(0.42, 1.0, 0.76) * choisi * (0.2 + lisere * 0.45);
      }`).replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor + 0.08 * (bruit(vRepos * 7.0) - 0.5), 0.92, habit);
      if (oeilPeint > 0.5) roughnessFactor = 0.08;`).replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      {
        // Grain de la peau et trame du tissu, effacés quand ils deviennent plus fins qu'un pixel.
        float net = (1.0 - smoothstep(0.03, 0.09, length(fwidth(vRepos)))) * (1.0 - oeilPeint);
        float relief = (bruit(vRepos * 17.0) * 0.6 + bruit(vRepos * 41.0) * 0.4) * 0.035 * net;
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1);
        normal = normalize(abs(det) * normal - sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2));
      }`);
  };
  materiau.customProgramCacheKey = () => `peau-${sexe}`;
  return materiau;
}

// Silhouette en verre : vive sur les bords, presque invisible au centre, visible même à travers le corps.
function contour(couleur) {
  return new THREE.ShaderMaterial({
    uniforms: { uCouleur: { value: new THREE.Color(couleur) } },
    vertexShader: `varying vec3 vNormale; varying vec3 vVue;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vNormale = normalize(normalMatrix * normal); vVue = -p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `uniform vec3 uCouleur; varying vec3 vNormale; varying vec3 vVue;
      void main() {
        float bord = 1.0 - abs(dot(normalize(vNormale), normalize(vVue)));
        gl_FragColor = vec4(uCouleur * 1.3, pow(bord, 3.0) * 0.95 + 0.04);
      }`,
    transparent: true, depthWrite: false, depthTest: false,
  });
}

function jeter(objet) {
  objet.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  objet.removeFromParent();
}

// ---------------- LA SCÈNE ----------------
// Un petit studio photo : quelques panneaux lumineux qui se reflètent sur la peau et les yeux.
function studio(rendu) {
  const piece = new THREE.Scene();
  piece.background = new THREE.Color(0x1a2220);
  const panneau = (couleur, force, x, y, z, l, h) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(l, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(couleur).multiplyScalar(force) }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    piece.add(m);
  };
  panneau(0xfff1e4, 4, 4, 4, 5, 3, 4);
  panneau(0xe4ecff, 1.5, -6, 1, 2, 3, 5);
  panneau(0xffffff, 2.5, -2, 5, -4, 5, 2);
  panneau(0x8a6a58, 0.8, 0, -5, 0, 10, 10);
  const pmrem = new THREE.PMREMGenerator(rendu);
  const carte = pmrem.fromScene(piece, 0.03).texture;
  pmrem.dispose();
  jeter(piece);
  return carte;
}

function preparerScene() {
  const zone = $("#corps3d");
  const rendu = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  rendu.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  rendu.toneMapping = THREE.ACESFilmicToneMapping;
  zone.prepend(rendu.domElement);
  rendu.domElement.setAttribute("aria-hidden", "true");
  vue3d.rendu = rendu;
  vue3d.scene = new THREE.Scene();
  vue3d.camera = new THREE.PerspectiveCamera(22, 1, 10, 3000);
  rendu.shadowMap.enabled = true;
  rendu.shadowMap.type = THREE.PCFSoftShadowMap;
  vue3d.scene.environment = studio(rendu);
  const cle = new THREE.DirectionalLight(0xfff0e2, 2.5);
  cle.position.set(90, 340, 170);
  cle.castShadow = true;
  cle.shadow.mapSize.set(2048, 2048);
  Object.assign(cle.shadow.camera, { left: -110, right: 110, top: 220, bottom: -40, near: 50, far: 700 });
  cle.shadow.normalBias = 0.7;
  cle.shadow.bias = -0.0004;
  cle.target.position.set(0, 90, 0);
  const appoint = new THREE.DirectionalLight(0xdfe8ff, 0.5);
  appoint.position.set(-160, 90, 90);
  const contour = new THREE.DirectionalLight(0xd6efe6, 1.7);
  contour.position.set(-70, 150, -180);
  const hemi = new THREE.HemisphereLight(0xfff4ec, 0x141c1a, 0.35);
  vue3d.scene.add(hemi, cle, cle.target, appoint, contour);
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.35 }));
  sol.rotation.x = -Math.PI / 2;
  sol.receiveShadow = true;
  vue3d.scene.add(sol);
  const salle = solDeSalle();
  vue3d.scene.add(salle);
  vue3d.lumieres = { hemi, cle, appoint, contour, sol, salle };

  // Ombre douce sous les pieds.
  const toile = document.createElement("canvas");
  toile.width = toile.height = 128;
  const ctx = toile.getContext("2d"), fondu = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
  fondu.addColorStop(0, "rgba(0,0,0,0.6)");
  fondu.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = fondu;
  ctx.fillRect(0, 0, 128, 128);
  const ombre = new THREE.Mesh(new THREE.PlaneGeometry(110, 70), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(toile), transparent: true, depthWrite: false }));
  ombre.rotation.x = -Math.PI / 2;
  vue3d.scene.add(ombre);

  // Glisser fait tourner, et le corps continue sur son élan ; un tap montre la zone touchée ;
  // un double tap le remet de face.
  let depart = null, dernier = null, vitesse = 0, tapAvant = 0, tapAttente = 0, pince = null;
  const el = rendu.domElement, doigts = new Map();
  const ecartDoigts = () => { const [a, b] = [...doigts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  el.addEventListener("pointerdown", (e) => {
    cancelAnimationFrame(vue3d.animation);
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.size === 2) {
      // Deux doigts : on zoome au lieu de tourner.
      clearTimeout(tapAttente);
      const [a, b] = [...doigts.values()];
      pince = { d: ecartDoigts(), y: (a.y + b.y) / 2 - el.getBoundingClientRect().top };
      depart = null;
      el.setPointerCapture(e.pointerId);
      return;
    }
    if (doigts.size > 2) return;
    depart = { x: e.clientX, y: e.clientY, angle: vue3d.angle, t: performance.now(), bouge: 0 };
    dernier = { x: e.clientX, t: depart.t };
    vitesse = 0;
    el.setPointerCapture(e.pointerId);
  });
  let survolPrevu = 0;
  el.addEventListener("pointermove", (e) => {
    if (doigts.has(e.pointerId)) doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pince && doigts.size === 2) {
      const d = ecartDoigts();
      zoomer(d / pince.d, pince.y);
      pince.d = d;
      return;
    }
    if (!depart) {
      if (e.pointerType !== "mouse") return;
      cancelAnimationFrame(survolPrevu);
      survolPrevu = requestAnimationFrame(() => survoler(e));
      return;
    }
    const t = performance.now();
    depart.bouge = Math.max(depart.bouge, Math.abs(e.clientX - depart.x) + Math.abs(e.clientY - depart.y));
    if (t > dernier.t) vitesse = ((e.clientX - dernier.x) * 0.012) / (t - dernier.t);
    dernier = { x: e.clientX, t };
    tourner(depart.angle + (e.clientX - depart.x) * 0.012);
  });
  const lacher = (e) => {
    doigts.delete(e.pointerId);
    if (doigts.size < 2) pince = null;
  };
  el.addEventListener("pointerup", (e) => {
    lacher(e);
    const d = depart, t = performance.now();
    depart = null;
    if (!d) return;
    if (d.bouge < 8 && t - d.t < 350) {
      clearTimeout(tapAttente);
      if (t - tapAvant < 320) { tapAvant = 0; cacherInfo(); vue3d.zoom = 1; animerAngle(0); return; }
      tapAvant = t;
      const { clientX, clientY } = e;
      // À la souris, un clic ouvre directement la fiche du muscle ; au doigt, une bulle d'abord.
      const souris = e.pointerType === "mouse";
      tapAttente = setTimeout(() => (souris ? ouvrirFiche(zoneSous(clientX, clientY)) : toucher(clientX, clientY)), 320);
    } else if (Math.abs(vitesse) > 0.0004 && t - dernier.t < 80) elan(vitesse);
  });
  el.addEventListener("pointercancel", (e) => { lacher(e); depart = null; });
  // Pincer sur un pavé tactile d'ordinateur (molette + Ctrl) zoome aussi ; la molette seule fait défiler la page.
  el.addEventListener("wheel", (e) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomer(Math.exp(-e.deltaY * 0.01), e.clientY - el.getBoundingClientRect().top);
  }, { passive: false });
  el.addEventListener("pointerleave", () => { cancelAnimationFrame(survolPrevu); survoler(null); });
  // Clavier : flèches pour tourner, + et − pour zoomer, Début pour revenir de face.
  zone.addEventListener("keydown", (e) => {
    if (e.target !== zone) return;
    const pas = { ArrowLeft: -0.3, ArrowRight: 0.3, ArrowDown: -0.3, ArrowUp: 0.3, PageDown: -Math.PI / 2, PageUp: Math.PI / 2 }[e.key];
    if (pas) tourner(vue3d.angle + pas);
    else if (e.key === "+" || e.key === "=") zoomer(1.25);
    else if (e.key === "-" || e.key === "_") zoomer(0.8);
    else if (e.key === "Home" || e.key === "0") { vue3d.zoom = 1; animerAngle(0); }
    else if (e.key === "End") animerAngle(Math.PI);
    else if (e.key === "Escape" && vue3d.zoom > 1) { vue3d.zoom = 1; dessiner(); }
    else return;
    e.preventDefault();
  });
  new ResizeObserver(() => dessiner()).observe(zone);
  new IntersectionObserver(([e]) => { vue3d.visible = e.isIntersecting; }).observe(zone);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) vue3d.vie = requestAnimationFrame(vivre);
}

function tourner(angle) {
  vue3d.angle = angle;
  dessiner();
}

// Le corps ralentit doucement après un geste rapide.
function elan(v) {
  let avant = performance.now();
  const pas = (t) => {
    const dt = Math.min(48, t - avant);
    avant = t;
    tourner(vue3d.angle + v * dt);
    v *= Math.pow(0.996, dt);
    if (Math.abs(v) > 0.00004) vue3d.animation = requestAnimationFrame(pas);
  };
  vue3d.animation = requestAnimationFrame(pas);
}

// Va vers un angle par le chemin le plus court, en douceur.
function animerAngle(cible) {
  cancelAnimationFrame(vue3d.animation);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return tourner(cible);
  const de = vue3d.angle, ecart = ((((cible - de) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, debut = performance.now();
  const pas = (t) => {
    const f = Math.min(1, (t - debut) / 450);
    tourner(de + ecart * (1 - (1 - f) ** 3));
    if (f < 1) vue3d.animation = requestAnimationFrame(pas);
  };
  vue3d.animation = requestAnimationFrame(pas);
}

// Sol de salle de sport : dalles de caoutchouc, effacées sur les bords.
function solDeSalle() {
  const dalle = document.createElement("canvas");
  dalle.width = dalle.height = 256;
  const c = dalle.getContext("2d");
  c.fillStyle = "#2a2f2d";
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = i % 2 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.12)";
    c.fillRect(Math.random() * 256, Math.random() * 256, 1.6, 1.6);
  }
  c.strokeStyle = "#191d1c";
  c.lineWidth = 4;
  c.strokeRect(0, 0, 256, 256);
  const carte = new THREE.CanvasTexture(dalle);
  carte.wrapS = carte.wrapT = THREE.RepeatWrapping;
  carte.repeat.set(8, 8);
  carte.colorSpace = THREE.SRGBColorSpace;
  const halo = document.createElement("canvas");
  halo.width = halo.height = 128;
  const h = halo.getContext("2d"), fondu = h.createRadialGradient(64, 64, 10, 64, 64, 64);
  fondu.addColorStop(0, "#fff");
  fondu.addColorStop(1, "#000");
  h.fillStyle = fondu;
  h.fillRect(0, 0, 128, 128);
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardMaterial({ map: carte, alphaMap: new THREE.CanvasTexture(halo), transparent: true, roughness: 0.9, depthWrite: false }));
  sol.rotation.x = -Math.PI / 2;
  sol.position.y = -0.1;
  sol.receiveShadow = true;
  sol.visible = false;
  return sol;
}

// ---------------- L'AMBIANCE ----------------
const AMBIANCES = {
  studio: { hemi: 0.35, cle: 2.5, position: [90, 340, 170], appoint: 0.5, contour: 1.7, salle: false },
  salle: { hemi: 0.55, cle: 2.3, position: [40, 400, 110], appoint: 0.55, contour: 1.2, salle: true },
  spot: { hemi: 0.05, cle: 3.6, position: [10, 430, 60], appoint: 0.04, contour: 3, salle: false },
};

function ambiance(nom) {
  const a = AMBIANCES[nom] || AMBIANCES.studio, l = vue3d.lumieres;
  $("#corps3d").dataset.ambiance = AMBIANCES[nom] ? nom : "studio";
  if (!l) return;
  l.hemi.intensity = a.hemi;
  l.cle.intensity = a.cle;
  l.cle.position.set(...a.position);
  l.appoint.intensity = a.appoint;
  l.contour.intensity = a.contour;
  l.salle.visible = a.salle;
  l.sol.visible = !a.salle;
  dessiner();
}

function dessiner() {
  const { rendu, camera, scene, groupe } = vue3d;
  const zone = $("#corps3d");
  const l = zone.clientWidth, h = zone.clientHeight;
  if (!rendu || !groupe || !l || !h) return;
  rendu.setSize(l, h);
  const H = vue3d.hauteur, t = Math.tan((camera.fov * Math.PI) / 360);
  camera.aspect = l / h;
  // Assez loin pour la hauteur cadrée, et pour la largeur quand le cadre est étroit.
  // Le zoom (pincer, Ctrl + molette, touches + et −) resserre le cadre autour du point visé.
  const [c0, h0, l0] = CADRES[vue3d.cadre], zoom = vue3d.zoom || 1;
  const hauteur = h0 / zoom, largeur = l0 / zoom;
  const centre = borne(c0 + (vue3d.foyer - c0) * (1 - 1 / zoom), hauteur / 2 - 0.04, 1.02 - hauteur / 2);
  const deux = vue3d.pivots.length > 1, large = deux ? Math.max(largeur * 1.35, 1.12) * (vue3d.ecartCote || 1) : largeur;
  const d = Math.max((H * hauteur) / (2 * t), (H * large) / (2 * t * camera.aspect));
  camera.position.set(0, H * (centre + 0.06 * hauteur), d);
  camera.lookAt(0, H * centre, 0);
  camera.updateProjectionMatrix();
  groupe.rotation.y = deux ? 0 : vue3d.angle;
  if (deux) for (const p of vue3d.pivots) p.rotation.y = vue3d.angle;
  rendu.render(scene, camera);
  // Étiquettes des mesures : écartées les unes des autres pour ne jamais se chevaucher.
  const ecart = l < 420 ? 30 : 34;
  for (const cote of ["gauche", "droite"]) {
    const liste = vue3d.reperes.filter((r) => r.etiquette.classList.contains(cote)).map((r) => {
      const p = r.centre.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), vue3d.angle).project(camera);
      return { r, y: ((1 - p.y) / 2) * h };
    }).sort((a, b) => a.y - b.y);
    for (let i = 1; i < liste.length; i++) liste[i].y = Math.max(liste[i].y, liste[i - 1].y + ecart);
    for (const { r, y } of liste) {
      r.etiquette.style.top = `${y}px`;
      r.etiquette.hidden = vue3d.cadre !== "tout" || zoom > 1.05 || deux || y < 14 || y > h - 14;
    }
  }
  $("#corps3d-dezoom").hidden = zoom <= 1.05;
  const degres = Math.round((((vue3d.angle * 180) / Math.PI) % 360 + 360) % 360);
  zone.setAttribute("aria-valuenow", degres);
  zone.setAttribute("aria-valuetext", `${vueDe(degres)}${zoom > 1.05 ? `, zoom × ${fmtKg(Math.round(zoom * 10) / 10)}` : ""}`);
}

// Comment on voit le corps pour un angle donné (pour les lecteurs d'écran).
function vueDe(degres) {
  const a = (degres + 22.5) % 360;
  return ["De face", "De trois quarts", "De profil", "De dos, trois quarts", "De dos", "De dos, trois quarts", "De profil", "De trois quarts"][Math.floor(a / 45)];
}

// Zoom autour d'un point de l'écran (y en pixels dans la vue), entre 1 et 3,2.
function zoomer(facteur, yEcran) {
  const zone = $("#corps3d"), h = zone.clientHeight;
  const [c0, h0] = CADRES[vue3d.cadre], zoom = vue3d.zoom || 1;
  if (yEcran != null && h) {
    const hauteur = h0 / zoom, centre = borne(c0 + (vue3d.foyer - c0) * (1 - 1 / zoom), hauteur / 2 - 0.04, 1.02 - hauteur / 2);
    vue3d.foyer = borne(centre + (0.5 - yEcran / h) * hauteur, 0, 1);
  }
  vue3d.zoom = borne(zoom * facteur, 1, 3.2);
  if (vue3d.zoom > 1.05) cacherInfo();
  dessiner();
}

const COTES = { poitrine_cm: ["Poitrine", "droite"], bras_cm: ["Bras", "gauche"], taille_cm: ["Taille", "gauche"], hanches_cm: ["Hanches", "droite"], cuisse_cm: ["Cuisse", "gauche"] };

async function renderCorps3d() {
  if (!$("#view-corps").classList.contains("is-active")) return;
  const note = $("#corps3d-note");
  try {
    if (!vue3d.modele) note.textContent = "Chargement du corps…";
    await preparer3d();
  } catch {
    note.textContent = "La vue 3D n'est pas disponible sur cet appareil ou sans connexion.";
    return;
  }
  const { valeurs, debut } = mesuresAffichees();
  const compo = composition(valeurs.taille_cm, poidsAu($("#mens-date").value || toDateStr()));
  const pos = positions(ajuster(valeurs, compo), compo);

  if (vue3d.groupe) jeter(vue3d.groupe);
  const groupe = new THREE.Group();
  const pose = poser(pos);
  vue3d.repos = pos;
  vue3d.poseAffichee = vue3d.pose;
  const forme = geometrie(pose);
  dessinerMuscles(forme, compo);
  const couleur = $("#corps3d-couleur").value, sup = $("#corps3d-superposer").value;
  const objectif = poidsObjectif(), optionObjectif = $("#corps3d-superposer").querySelector('[value="objectif"]');
  optionObjectif.textContent = objectif ? `Mon corps à ${fmtKg(objectif)} kg (objectif)` : "Mon corps à l'objectif (à régler dans Profil)";
  optionObjectif.disabled = !objectif;
  vue3d.modeCouleur.value = couleur === "perte" ? 1 : 0;
  const n = forme.attributes.oeil.count, liste = $("#corps3d-muscles-liste");
  let eclat = new Float32Array(n), bord = new Float32Array(n);
  liste.classList.toggle("perte", couleur === "perte");
  if (couleur === "muscles") {
    travailEnCache ||= travailMuscles();
    const travail = await travailEnCache;
    ({ e: eclat, bord } = eclatMuscles(profil3d().sexe, travail.series, vue3d.modele.indices));
    legendeMuscles(travail.series);
  } else if (couleur === "perte") {
    const avant = corpsDebut();
    if (avant) { const p = pertes(forme, avant); eclat = p.e; legendePerte(p.parGroupe, avant); }
    else liste.innerHTML = `<li class="oublie"><span>Pèse-toi d'abord quelques fois pour voir où tu fonds.</span></li>`;
  }
  forme.setAttribute("eclat", new THREE.BufferAttribute(eclat, 1));
  forme.setAttribute("survol", new THREE.BufferAttribute(new Float32Array(n), 1));
  vue3d.zoneEclairee = null;
  vue3d.masques = null;
  forme.setAttribute("bord", new THREE.BufferAttribute(bord, 1));
  $("#corps3d").classList.toggle("muscles", couleur !== "peau");
  liste.hidden = couleur === "peau";
  cacherInfo();
  const corps = new THREE.Mesh(forme, peau());
  vue3d.corps = corps;
  vue3d.temps = null;
  vue3d.anneaux = [];
  vue3d.pivots = [];
  corps.castShadow = corps.receiveShadow = true;
  groupe.add(corps);
  const avant = sup === "debut" || sup === "cote" ? corpsDebut() : sup === "objectif" && objectif ? corpsEstime(objectif) : null;
  if (avant && sup !== "cote") {
    // Le corps du début, plus large, dépasse autour du corps actuel. Le corps objectif, plus mince, est
    // à l'intérieur : on le dessine par-dessus, et ce qui dépasse de sa silhouette verte reste à perdre.
    const silhouette = new THREE.Mesh(geometrie(formeDe(avant)), contour(sup === "objectif" ? 0x6ee7b7 : 0xff8a4d));
    silhouette.renderOrder = 2;
    groupe.add(silhouette);
  } else if (avant) {
    // Côte à côte : le corps du début à gauche, celui d'aujourd'hui à droite, chacun tourne sur lui-même.
    const ecart = Math.max(profil3d().H * 0.23, demiLargeur(pose) * 1.06), gauche = new THREE.Group(), droite = new THREE.Group();
    const geo = geometrie(formeDe(avant)), vide = new Float32Array(n);
    geo.setAttribute("eclat", new THREE.BufferAttribute(vide, 1));
    geo.setAttribute("bord", new THREE.BufferAttribute(vide, 1));
    geo.setAttribute("survol", new THREE.BufferAttribute(vide, 1));
    const vieux = new THREE.Mesh(geo, peau());
    vieux.castShadow = vieux.receiveShadow = true;
    gauche.add(vieux);
    droite.add(corps);
    gauche.position.x = -ecart;
    droite.position.x = ecart;
    groupe.add(gauche, droite);
    vue3d.pivots = [gauche, droite];
    vue3d.ecartCote = ecart / (profil3d().H * 0.23);
    $("#c3d-cote-avant").textContent = `${formatDate(avant.date)} · ${fmtKg(avant.kg)} kg`;
    $("#c3d-cote-apres").textContent = `Aujourd'hui · ${dernierPoids() ? `${fmtKg(dernierPoids())} kg` : ""}`;
  }
  const deux = vue3d.pivots.length > 1;
  $("#corps3d").classList.toggle("cote", deux);
  $("#corps3d-cote").hidden = !deux;

  $("#corps3d").querySelectorAll(".c3d-etiquette").forEach((e) => e.remove());
  vue3d.reperes = [];
  const jaune = new THREE.MeshBasicMaterial({ color: 0xffc24b });
  const lignes = [];
  for (const [cle, [nom, cote]] of Object.entries(COTES)) {
    const connue = valeurs[cle] != null;
    const delta = connue ? Math.round((valeurs[cle] - debut[cle]) * 10) / 10 : 0;
    const texte = connue ? `${fmtKg(valeurs[cle])} cm` : "à mesurer";
    const suite = delta ? `${delta > 0 ? "+" : "−"}${fmtKg(Math.abs(delta))}` : "";
    const points = ruban(pos, cle).trace;
    // Le ruban suit l'os qui porte cette partie du corps.
    const os = pose.os[vue3d.modele.squelette.indice[OS_DES_MESURES[cle]]];
    const trace = points.map((p) => new THREE.Vector3(...p).applyMatrix4(os));
    const centre = trace.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(trace.length);
    if (connue && couleur === "peau" && !deux) {
      const courbe = new THREE.CatmullRomCurve3(trace.map((p) => p.clone().sub(centre).multiplyScalar(1.02).add(centre)), true);
      const anneau = new THREE.Mesh(new THREE.TubeGeometry(courbe, 96, 0.4, 6, true), jaune);
      vue3d.anneaux.push(anneau);
      groupe.add(anneau);
    }
    const etiquette = document.createElement("div");
    etiquette.className = `c3d-etiquette ${cote}${connue ? "" : " vide"}`;
    etiquette.setAttribute("aria-hidden", "true");
    etiquette.innerHTML = `<small>${nom}</small><b>${texte}${suite ? ` <i>${suite}</i>` : ""}</b>`;
    $("#corps3d").appendChild(etiquette);
    vue3d.reperes.push({ etiquette, centre });
    lignes.push(`${nom} : ${texte}`);
  }
  vue3d.groupe = groupe;
  vue3d.hauteur = profil3d().H;
  vue3d.scene.add(groupe);
  $("#corps3d-desc").textContent = `${lignes.join(", ")}. Flèches pour tourner, plus et moins pour zoomer, Début pour revenir de face.`;
  const curseur = $("#corps3d-temps"), etapes = etapesTemps();
  $("#corps3d-voyage").hidden = !etapes || deux;
  if (etapes) {
    curseur.max = (etapes.dates.length - 1) * 100;
    curseur.value = etapes.present * 100;
    $("#corps3d-temps-ici").style.left = `${(etapes.present / (etapes.dates.length - 1)) * 100}%`;
    $("#corps3d-temps-debut").textContent = etapes.present ? formatDate(state.poidsHistorique[0].date) : "";
  }
  $("#corps3d-temps-date").textContent = "Aujourd'hui";
  $("#corps3d-temps-poids").textContent = dernierPoids() ? `${fmtKg(dernierPoids())} kg` : "";
  $("#corps3d").classList.remove("passe");
  note.textContent = MESURES.some(([k]) => valeurs[k] == null)
    ? "Les zones « à mesurer » suivent ta taille et ton poids."
    : matchMedia("(pointer: coarse)").matches
      ? "Glisse pour tourner, pince pour zoomer, touche un muscle pour ses chiffres, double-tape pour revenir."
      : "Glisse pour tourner, survole un muscle pour son nom, clique pour sa fiche.";
  dessiner();
}

let attente3d = 0;
const planifier3d = () => { clearTimeout(attente3d); attente3d = setTimeout(renderCorps3d, 250); };
document.addEventListener("sport:mesures", planifier3d);
for (const [k] of MESURES) $(`#mens-${k}`).addEventListener("input", planifier3d);
$("#corps3d-superposer").addEventListener("change", renderCorps3d);
$("#corps3d-temps").addEventListener("input", (e) => voyager(Number(e.target.value)));
$("#corps3d-couleur").addEventListener("change", async (e) => {
  vue3d.montre.value = 0;
  await renderCorps3d();
  if (e.target.value !== "peau") allumer();
});
// Pose et ambiance : gardées sur l'appareil.
const LS_OPTIONS_3D = "sport_corps3d";
const options3d = () => ({ pose: "repos", ambiance: "studio", ...getLS(LS_OPTIONS_3D, {}) });
vue3d.pose = POSES[options3d().pose] ? options3d().pose : "repos";
$("#corps3d-pose").value = vue3d.pose;
$("#corps3d-ambiance").value = options3d().ambiance;
ambiance(options3d().ambiance);
$("#corps3d-pose").addEventListener("change", (e) => {
  vue3d.pose = e.target.value;
  setLS(LS_OPTIONS_3D, { ...options3d(), pose: vue3d.pose });
  changerPose(vue3d.pose, renderCorps3d);
});
$("#corps3d-ambiance").addEventListener("change", (e) => {
  setLS(LS_OPTIONS_3D, { ...options3d(), ambiance: e.target.value });
  ambiance(e.target.value);
});
$("#corps3d-info").addEventListener("click", (e) => {
  if (e.target.closest(".c3d-info-fermer")) return cacherInfo();
  const z = e.target.closest("[data-fiche]")?.dataset.fiche;
  if (z) { cacherInfo(); return ouvrirFiche(z); }
  const k = e.target.closest("[data-mesurer]")?.dataset.mesurer;
  if (!k) return;
  cacherInfo();
  const champ = $(`#mens-${k}`);
  champ.scrollIntoView({ block: "center", behavior: "smooth" });
  champ.focus({ preventScroll: true });
});
document.addEventListener("sport:refresh", () => { travailEnCache = null; historiqueEnCache = null; });
$("#corps3d-muscles-liste").addEventListener("click", (e) => {
  const z = e.target.closest("[data-fiche]")?.dataset.fiche;
  if (z) ouvrirFiche(z);
});
// Liste des muscles sous le corps : survoler un nom l'éclaire et tourne le corps vers lui, cliquer ouvre sa fiche.
const MUSCLES_DE_DOS = ["trapezes", "dos", "lombaires", "triceps", "fessiers", "ischios", "mollets"];
$("#corps3d-noms").innerHTML = ZONES.slice(1).map((z) => `<button type="button" data-zone="${z}">${NOMS_ZONES[z]}</button>`).join("");
$("#corps3d-noms").addEventListener("click", (e) => {
  const z = e.target.closest("[data-zone]")?.dataset.zone;
  if (z) ouvrirFiche(z);
});
const montrerMuscle = (e) => {
  const z = e.target.closest?.("[data-zone]")?.dataset.zone;
  if (!z || !vue3d.corps || z === vue3d.zoneEclairee) return;
  eclairer(z);
  const cible = MUSCLES_DE_DOS.includes(z) ? Math.PI : 0;
  if (Math.abs(Math.cos(vue3d.angle) - Math.cos(cible)) > 0.6) animerAngle(cible);
};
$("#corps3d-noms").addEventListener("pointerover", montrerMuscle);
$("#corps3d-noms").addEventListener("focusin", montrerMuscle);
$("#corps3d-noms").addEventListener("pointerleave", () => eclairer(""));
$("#corps3d-noms").addEventListener("focusout", () => eclairer(""));
$("#corps3d-vues").addEventListener("click", (e) => {
  const b = e.target.closest("[data-angle]");
  if (b) animerAngle(Number(b.dataset.angle));
});
$("#corps3d-dezoom").addEventListener("click", () => { vue3d.zoom = 1; dessiner(); $("#corps3d").focus({ preventScroll: true }); });
$("#corps3d-cadres").addEventListener("click", (e) => {
  const b = e.target.closest("[data-cadre]");
  if (!b) return;
  vue3d.cadre = b.dataset.cadre;
  vue3d.zoom = 1;
  for (const x of e.currentTarget.children) x.setAttribute("aria-pressed", x === b);
  dessiner();
});
for (const [id, cle] of [["#app-teint", "teint"], ["#app-coupe", "coupe"], ["#app-couleur", "couleur"]]) {
  $(id).value = apparence()[cle];
  $(id).addEventListener("change", (e) => {
    const v = e.target.value;
    setLS(LS_APPARENCE, { ...apparence(), [cle]: cle === "coupe" ? v : Number(v) });
    renderCorps3d();
  });
}
