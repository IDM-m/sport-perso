// ============================================================
// Règles de calcul sans écran ni base : testées sous Node (tests/regles.test.js).
// ============================================================

// Exercices tenus dans le temps : leur « reps » est un nombre de secondes.
const RE_SECONDES = /planche|chaise|gainage|superman|isom[ée]trique|tenue/i;
const estEnSecondes = (nom) => RE_SECONDES.test(nom || "");
const fmtObjectif = (nom, n) => (estEnSecondes(nom) ? `${n} s` : `${n}`);

// MET de la marche ou de la course à plat selon la vitesse (repères ACSM), interpolé.
const MET_TAPIS = [[0, 1], [4, 3.0], [5, 3.5], [6, 4.3], [8, 8.3], [10, 9.8], [12, 11.5]];
function metTapis(kmh) {
  const v = Math.min(12, Math.max(0, Number(kmh) || 0));
  for (let k = 1; k < MET_TAPIS.length; k++) {
    const [v1, m1] = MET_TAPIS[k];
    if (v <= v1) {
      const [v0, m0] = MET_TAPIS[k - 1];
      return Math.round((m0 + ((v - v0) / (v1 - v0)) * (m1 - m0)) * 100) / 100;
    }
  }
  return MET_TAPIS[MET_TAPIS.length - 1][1];
}

// Objectif de la semaine pour un exercice sans charge, d'après les deux dernières séances
// d'avant lundi. `base` : l'objectif du programme ; plafond à +50 % pour ne pas étirer le circuit.
// Tout réussi → ce qui a été fait + 2 reps (+ 5 s) ; raté deux fois → base − 2 ; sinon la base.
function objectifSemaine({ base, nbSeries, enSecondes, der, avant }) {
  if (!(base > 0)) return null;
  const pas = enSecondes ? 5 : 2;
  const plafond = Math.floor(base * 1.5);
  const mini = (s) => Math.min(...s.sets.map((x) => Number(x.reps) || 0));
  const complet = (s) => s?.sets?.length >= nbSeries;
  if (complet(der) && mini(der) >= base) {
    const fait = mini(der);
    const n = Math.min(plafond, fait + pas);
    return { n, sens: n > fait ? "up" : "same" };
  }
  if (complet(der) && complet(avant) && mini(der) < base && mini(avant) < base) {
    return { n: Math.max(pas, base - pas), sens: "down" };
  }
  return { n: base, sens: "same" };
}

// Durée du cardio de la semaine : +1 min sur ce qui a été fait, si la durée prévue l'a été.
function dureeCardioSemaine({ prevue, faite }) {
  if (!(faite >= prevue)) return prevue;
  return Math.min(Math.floor(prevue * 1.5), Math.round(faite) + 1);
}

// Réponse de l'API Open Food Facts (produit par code-barres) → produit de la fiche Nutrition.
function produitDepuisOFF(j) {
  const p = j?.status === 1 ? j.product : null;
  const kcal100 = Number(p?.nutriments?.["energy-kcal_100g"]);
  if (!p?.product_name || !Number.isFinite(kcal100)) return null;
  const marque = String(p.brands || "").split(",")[0].trim();
  return {
    nom: [p.product_name, marque].filter(Boolean).join(" · "),
    kcal100, prot100: Number(p.nutriments.proteins_100g) || 0,
    portion: Number(p.serving_quantity) > 0 ? Number(p.serving_quantity) : 100,
  };
}

// Trois remplaçants par exercice, du plus proche au plus éloigné : même muscle, autre matériel,
// ou version plus facile quand l'exercice ne passe pas. Valables pour la séance du jour seulement.
const REMPLACANTS = {
  // Pecs
  "Développé couché barre": ["Développé couché haltères", "Développé incliné Smith", "Pompes"],
  "Développé couché haltères": ["Développé couché barre", "Dips machine", "Pompes"],
  "Développé incliné haltères": ["Développé incliné Smith", "Développé couché haltères", "Pompes déclinées"],
  "Développé incliné Smith": ["Développé incliné haltères", "Développé couché haltères", "Pompes déclinées"],
  "Pec fly": ["Écarté haltères", "Développé couché haltères", "Pompes"],
  "Pompes": ["Pompes inclinées", "Pompes sur les genoux", "Développé couché haltères"],
  "Dips machine": ["Dips assistées", "Développé couché haltères", "Dips sur banc"],
  // Épaules
  "Développé Arnold": ["Développé haltères assis", "Développé militaire", "Élévation frontale"],
  "Développé haltères assis": ["Développé Arnold", "Développé militaire", "Élévation latérale"],
  "Développé militaire": ["Développé haltères assis", "Développé Arnold", "Élévation latérale"],
  "Élévation latérale": ["Élévation latérale à la poulie", "Développé haltères assis", "Élévation frontale"],
  "Oiseau à la poulie": ["Oiseau haltères", "Reverse pec deck", "Face pull"],
  "Reverse pec deck": ["Oiseau haltères", "Oiseau à la poulie", "Face pull"],
  "Oiseau haltères": ["Reverse pec deck", "Oiseau à la poulie", "Face pull"],
  "Rotation externe haltères": ["Rotation externe à la poulie", "Face pull", "Oiseau haltères"],
  // Dos
  "Rowing": ["T-bar row", "Rowing haltère unilatéral", "Tirage horizontal bilatéral"],
  "Rowing haltère unilatéral": ["Rowing", "Tirage horizontal unilatéral", "T-bar row"],
  "Soulevé de terre": ["Soulevé de terre roumain", "Hyperextensions lombaires", "Rowing"],
  "Superman": ["Hyperextensions lombaires", "Bird dog", "Planche"],
  "Tirage horizontal bilatéral": ["Tirage horizontal unilatéral", "Rowing", "Rowing haltère unilatéral"],
  "Tirage vertical bilatéral": ["Tirage vertical unilatéral", "Tractions", "Tractions assistées"],
  "Tirage vertical unilatéral": ["Tirage vertical bilatéral", "Tractions assistées", "Rowing haltère unilatéral"],
  "Tractions": ["Tractions assistées", "Tirage vertical bilatéral", "Tirage vertical unilatéral"],
  // Bras
  "Curl barre": ["Curl haltères", "Curl à la poulie", "Curl pupitre"],
  "Curl haltères": ["Curl barre", "Curl à la poulie", "Curl marteau"],
  "Curl incliné haltères": ["Curl haltères", "Curl pupitre", "Curl à la poulie"],
  "Curl marteau": ["Reverse curl", "Curl haltères", "Curl à la poulie"],
  "Extension triceps au-dessus de la tête": ["Barre au front", "Triceps poulie corde", "Dips sur banc"],
  "Triceps poulie barre droite": ["Triceps poulie corde", "Barre au front", "Dips sur banc"],
  "Triceps poulie corde": ["Triceps poulie barre droite", "Extension triceps au-dessus de la tête", "Dips sur banc"],
  // Abdos
  "Planche": ["Planche sur les genoux", "Dead bug", "Planche latérale"],
  "Planche latérale": ["Planche latérale sur les genoux", "Planche", "Dead bug"],
  // Jambes
  "Chaise contre le mur": ["Squat au poids du corps", "Pont fessier", "Fentes"],
  "Fentes": ["Fentes arrière", "Squat au poids du corps", "Step-up sur chaise"],
  "Mollets debout": ["Mollets sur une jambe", "Corde à sauter", "Montées de genoux"],
  "Squat au poids du corps": ["Squat sur chaise", "Chaise contre le mur", "Fentes arrière"],
  "Squats sautés": ["Squat au poids du corps", "Step-up sur chaise", "Skaters"],
  // Cardio à la maison
  "Burpees": ["Burpees sans saut", "Mountain climbers", "Jumping jacks"],
  "Jumping jacks": ["Jumping jacks sans saut", "Montées de genoux", "Corde à sauter"],
  "Montées de genoux": ["Marche rapide sur place", "Jumping jacks", "Corde à sauter"],
  "Mountain climbers": ["Mountain climbers lents", "Planche", "Montées de genoux"],
  "Skaters": ["Fentes arrière", "Jumping jacks", "Squat au poids du corps"],
  "Corde à sauter": ["Jumping jacks", "Montées de genoux", "Skaters"],
};

// Exercices ajoutés au catalogue pour servir de remplaçants : [nom, type, groupe, MET, suivi des records]
const NOUVEAUX_EXERCICES = [
  ["Pompes inclinées", "muscu", "pecs", 6, false], ["Pompes sur les genoux", "muscu", "pecs", 5, false],
  ["Pompes déclinées", "muscu", "pecs", 8, false], ["Écarté haltères", "muscu", "pecs", 3.5, false],
  ["Élévation latérale à la poulie", "muscu", "epaules", 3.5, false], ["Face pull", "muscu", "epaules", 3.5, false],
  ["Rotation externe à la poulie", "muscu", "epaules", 3, false],
  ["Soulevé de terre roumain", "muscu", "dos", 6, false], ["Bird dog", "muscu", "dos", 2.5, false],
  ["Tractions assistées", "muscu", "dos", 5, false],
  ["Planche sur les genoux", "muscu", "abdos", 2.5, false], ["Planche latérale sur les genoux", "muscu", "abdos", 2.5, false],
  ["Dead bug", "muscu", "abdos", 3, false],
  ["Pont fessier", "muscu", "jambes", 3.5, false], ["Fentes arrière", "muscu", "jambes", 4, false],
  ["Step-up sur chaise", "muscu", "jambes", 5, false], ["Mollets sur une jambe", "muscu", "jambes", 3, false],
  ["Squat sur chaise", "muscu", "jambes", 4, false],
  ["Burpees sans saut", "mixte", "full_body", 6, false], ["Jumping jacks sans saut", "mixte", "full_body", 4.5, false],
  ["Mountain climbers lents", "mixte", "full_body", 5, false], ["Marche rapide sur place", "cardio", "full_body", 4, false],
];

// Les remplaçants d'un exercice présents dans le catalogue du compte, dans l'ordre prévu.
function remplacantsDe(nom, exercices) {
  return (REMPLACANTS[nom] || []).map((n) => exercices.find((e) => e.nom === n)).filter(Boolean);
}

// Choix affichés pour une série, dans un ordre qui ne bouge pas : l'exercice prévu au programme,
// puis ses équivalents ; celui en cours est marqué actif. Vide s'il n'a pas d'équivalent connu.
function optionsExo(serie, exercices) {
  const prevu = exercices.find((e) => e.id === (serie.origine || serie.exerciceId));
  if (!prevu) return [];
  const equivalents = remplacantsDe(prevu.nom, exercices);
  if (!equivalents.length) return [];
  return [prevu, ...equivalents].map((e) => ({ ...e, actif: e.id === serie.exerciceId }));
}

// Remplace l'exercice de la série i et des séries pas encore faites du même exercice (séance du jour).
// La 1re fois, garde l'exercice prévu et ses valeurs (charge, reps, objectif) pour pouvoir y revenir.
// connu : dernière série notée du nouvel exercice ({ poidsKg, reps }), ou rien.
function remplacerSeries(series, i, id, connu) {
  const ancien = series[i]?.exerciceId;
  if (!id || !ancien || id === ancien) return false;
  // Même exercice ET même exercice prévu : une série déjà prévue sur le nouvel exercice n'est pas emportée.
  const prevuDe = (s) => s.origine || s.exerciceId;
  series.forEach((s, k) => {
    if (k !== i && (s.done || s.exerciceId !== ancien || prevuDe(s) !== prevuDe(series[i]))) return;
    const origine = s.origine || ancien;
    const prevu = s.prevu || { poidsKg: s.poidsKg, reps: s.reps, cible: s.cible };
    if (id === origine) {
      Object.assign(s, { exerciceId: id, ...prevu, done: false });
      delete s.origine;
      delete s.prevu;
    } else {
      Object.assign(s, { exerciceId: id, origine, prevu, poidsKg: connu?.poidsKg || 0, reps: connu?.reps || s.reps, cible: 0, done: false });
    }
  });
  return true;
}

// Applique les choix faits sur la liste du jour ({ idPrévu: idChoisi }) à des séries chargées
// depuis le programme. connuDe(id) : dernière série notée de cet exercice, ou rien.
function appliquerChoix(series, choix, connuDe) {
  for (const [prevu, nouveau] of Object.entries(choix || {})) {
    const i = series.findIndex((s) => s.exerciceId === prevu && !s.origine && !s.done);
    if (i >= 0) remplacerSeries(series, i, nouveau, connuDe(nouveau));
  }
}

if (typeof module !== "undefined") module.exports = { estEnSecondes, fmtObjectif, metTapis, objectifSemaine, dureeCardioSemaine, produitDepuisOFF, REMPLACANTS, NOUVEAUX_EXERCICES, remplacantsDe, optionsExo, remplacerSeries, appliquerChoix };
