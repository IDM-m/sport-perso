const test = require("node:test");
const assert = require("node:assert/strict");
const { estEnSecondes, fmtObjectif, metTapis, objectifSemaine, dureeCardioSemaine, REMPLACANTS, NOUVEAUX_EXERCICES, remplacantsDe, remplacerSeries, optionsExo, appliquerChoix } = require("../regles.js");

const sets = (...reps) => ({ sets: reps.map((reps) => ({ reps })) });

test("exercices en secondes repérés par le nom", () => {
  assert.equal(estEnSecondes("Planche latérale"), true);
  assert.equal(estEnSecondes("Chaise contre le mur"), true);
  assert.equal(estEnSecondes("Squat au poids du corps"), false);
  assert.equal(estEnSecondes("Pompes"), false);
});

test("objectif affiché en s pour un exercice en secondes", () => {
  assert.equal(fmtObjectif("Planche", 40), "40 s");
  assert.equal(fmtObjectif("Pompes", 10), "10");
});

test("MET du tapis selon la vitesse", () => {
  assert.equal(metTapis(5), 3.5);
  assert.ok(Math.abs(metTapis(7) - 6.3) < 0.01);
  assert.equal(metTapis(15), 11.5);
  assert.equal(metTapis(0), 1);
});

test("tout réussi : reps faites + 2", () => {
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 4, enSecondes: false, der: sets(10, 11, 10, 12) }), { n: 12, sens: "up" });
});

test("la progression continue d'une semaine à l'autre", () => {
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 4, enSecondes: false, der: sets(12, 12, 12, 12) }), { n: 14, sens: "up" });
});

test("tout réussi en secondes : +5 s", () => {
  assert.deepEqual(objectifSemaine({ base: 30, nbSeries: 3, enSecondes: true, der: sets(30, 30, 30) }), { n: 35, sens: "up" });
});

test("plafond à +50 % de l'objectif du programme", () => {
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 2, enSecondes: false, der: sets(14, 14) }), { n: 15, sens: "up" });
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 2, enSecondes: false, der: sets(15, 16) }), { n: 15, sens: "same" });
});

test("raté une fois : on garde l'objectif du programme", () => {
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 3, enSecondes: false, der: sets(10, 8, 9) }), { n: 10, sens: "same" });
});

test("raté deux fois de suite : objectif - 2", () => {
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 3, enSecondes: false, der: sets(10, 8, 9), avant: sets(10, 10, 8) }), { n: 8, sens: "down" });
});

test("progression garde sans historique complet", () => {
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 4, enSecondes: false, der: sets(10, 10) }), { n: 10, sens: "same" });
  assert.deepEqual(objectifSemaine({ base: 10, nbSeries: 4, enSecondes: false }), { n: 10, sens: "same" });
  assert.equal(objectifSemaine({ base: 0, nbSeries: 4, enSecondes: false }), null);
});

test("cardio : +1 min si la durée a été faite, plafond +50 %", () => {
  assert.equal(dureeCardioSemaine({ prevue: 8, faite: 8 }), 9);
  assert.equal(dureeCardioSemaine({ prevue: 8, faite: 10 }), 11);
  assert.equal(dureeCardioSemaine({ prevue: 10, faite: 5 }), 10);
  assert.equal(dureeCardioSemaine({ prevue: 10 }), 10);
  assert.equal(dureeCardioSemaine({ prevue: 10, faite: 15 }), 15);
});

const { produitDepuisOFF } = require("../regles.js");

test("fiche Open Food Facts lue en produit", () => {
  const j = { status: 1, product: { product_name: "Pâte à tartiner", brands: "Nutella,Ferrero", serving_quantity: 15, nutriments: { "energy-kcal_100g": 539, proteins_100g: 6.3 } } };
  assert.deepEqual(produitDepuisOFF(j), { nom: "Pâte à tartiner · Nutella", kcal100: 539, prot100: 6.3, portion: 15 });
});

test("produit inconnu ou sans calories : rien", () => {
  assert.equal(produitDepuisOFF({ status: 0 }), null);
  assert.equal(produitDepuisOFF({ status: 1, product: { product_name: "Eau", nutriments: {} } }), null);
  assert.equal(produitDepuisOFF(null), null);
});

test("portion par défaut : 100 g", () => {
  const j = { status: 1, product: { product_name: "Riz", nutriments: { "energy-kcal_100g": 130 } } };
  assert.deepEqual(produitDepuisOFF(j), { nom: "Riz", kcal100: 130, prot100: 0, portion: 100 });
});

const catalogue = (...noms) => noms.map((nom, i) => ({ id: `id${i}`, nom }));

test("remplaçants : les 3 prévus, dans l'ordre, pris dans le catalogue", () => {
  const exos = catalogue("Développé couché barre", "Pompes", "Développé couché haltères", "Développé incliné Smith");
  assert.deepEqual(remplacantsDe("Développé couché barre", exos).map((e) => e.nom), ["Développé couché haltères", "Développé incliné Smith", "Pompes"]);
});

test("remplaçants : un exercice absent du catalogue est sauté, inconnu donne une liste vide", () => {
  const exos = catalogue("Pompes", "Pompes inclinées");
  assert.deepEqual(remplacantsDe("Pompes", exos).map((e) => e.nom), ["Pompes inclinées"]);
  assert.deepEqual(remplacantsDe("Exercice inventé", exos), []);
});

test("remplaçants : chaque exercice en a 3, différents et différents de lui", () => {
  for (const [nom, liste] of Object.entries(REMPLACANTS)) {
    assert.equal(liste.length, 3, nom);
    assert.equal(new Set(liste).size, 3, nom);
    assert.ok(!liste.includes(nom), nom);
  }
});

test("remplaçants : les nouveaux exercices sont bien décrits", () => {
  for (const [nom, type, groupe, met] of NOUVEAUX_EXERCICES) {
    assert.ok(nom && ["muscu", "mixte", "cardio"].includes(type) && groupe && met > 0, nom);
  }
});

test("remplacement : séries faites gardées, revenir à l'exercice prévu rend charge, reps et objectif prévus", () => {
  const series = [
    { exerciceId: "A", poidsKg: 60, reps: 8, cible: 62.5, done: true },
    { exerciceId: "A", poidsKg: 60, reps: 8, cible: 62.5, done: false },
    { exerciceId: "C", poidsKg: 10, reps: 12, cible: 0, done: false },
  ];
  remplacerSeries(series, 1, "B", { poidsKg: 20, reps: 10 });
  assert.deepEqual(series.map((s) => [s.exerciceId, s.poidsKg, s.reps]), [["A", 60, 8], ["B", 20, 10], ["C", 10, 12]]);
  remplacerSeries(series, 1, "D", undefined);
  assert.deepEqual([series[1].exerciceId, series[1].poidsKg, series[1].reps, series[1].origine], ["D", 0, 10, "A"]);
  remplacerSeries(series, 1, "A", { poidsKg: 55, reps: 5 });
  assert.deepEqual([series[1].exerciceId, series[1].poidsKg, series[1].reps, series[1].cible, series[1].origine, series[1].prevu], ["A", 60, 8, 62.5, undefined, undefined]);
});

test("options d'exercice : ordre fixe (prévu puis équivalents), l'actuel marqué, rien sans équivalent", () => {
  const exos = catalogue("Pompes", "Pompes inclinées", "Pompes sur les genoux", "Développé couché haltères", "Curl pupitre");
  const id = (nom) => exos.find((e) => e.nom === nom).id;
  const vue = (o) => o.map((e) => (e.actif ? "*" : "") + e.nom);
  assert.deepEqual(vue(optionsExo({ exerciceId: id("Pompes") }, exos)), ["*Pompes", "Pompes inclinées", "Pompes sur les genoux", "Développé couché haltères"]);
  assert.deepEqual(vue(optionsExo({ exerciceId: id("Pompes inclinées"), origine: id("Pompes") }, exos)), ["Pompes", "*Pompes inclinées", "Pompes sur les genoux", "Développé couché haltères"]);
  assert.deepEqual(optionsExo({ exerciceId: id("Curl pupitre") }, exos), []);
});

test("remplacement : revenir en arrière ne touche pas les séries d'un exercice déjà prévu plus loin", () => {
  const series = [
    { exerciceId: "M", poidsKg: 30, reps: 8, cible: 0, done: false },
    { exerciceId: "M", poidsKg: 30, reps: 8, cible: 0, done: false },
    { exerciceId: "E", poidsKg: 8, reps: 12, cible: 0, done: false },
  ];
  remplacerSeries(series, 0, "E", { poidsKg: 8, reps: 12 });
  remplacerSeries(series, 0, "M", undefined);
  assert.deepEqual(series.map((s) => s.exerciceId), ["M", "M", "E"]);
  assert.equal(series[2].origine, undefined);
});

test("choix faits sur la liste du jour : appliqués au chargement de la séance, prévu rendu possible", () => {
  const series = [
    { exerciceId: "A", poidsKg: 60, reps: 8, cible: 8, done: false },
    { exerciceId: "A", poidsKg: 60, reps: 8, cible: 8, done: false },
    { exerciceId: "C", poidsKg: 10, reps: 12, cible: 12, done: false },
  ];
  appliquerChoix(series, { A: "B", Z: "Y" }, (id) => (id === "B" ? { poidsKg: 20, reps: 10 } : undefined));
  assert.deepEqual(series.map((s) => [s.exerciceId, s.poidsKg, s.origine]), [["B", 20, "A"], ["B", 20, "A"], ["C", 10, undefined]]);
  appliquerChoix(series, { A: "B" }, () => undefined); // déjà appliqué : rien ne bouge
  assert.deepEqual(series.map((s) => s.exerciceId), ["B", "B", "C"]);
});
