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

if (typeof module !== "undefined") module.exports = { estEnSecondes, fmtObjectif, metTapis, objectifSemaine, dureeCardioSemaine, produitDepuisOFF };
