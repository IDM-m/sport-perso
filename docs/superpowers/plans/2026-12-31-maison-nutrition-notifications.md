# Séances maison, nutrition et notifications : plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mode circuit maison (repos puis effort enchaînés), progression sans matériel, tapis, scanner, repas rapides, notifications push et finitions d'audit.

**Architecture:** Scripts classiques chargés dans `index.html` (globaux, pas de modules). Les règles pures vont dans un nouveau `regles.js`, testable sous Node (`node --test`) grâce à un `module.exports` gardé. Le circuit vit dans `circuit.js` à côté de `salle.js` et réutilise son panneau, son bip et le chrono à heure de fin. Les notifications passent par une table Supabase, une fonction Edge et `pg_cron`.

**Tech Stack:** JS vanilla, Supabase (Postgres, RLS, Edge Functions Deno, pg_cron, pg_net), Web Push (VAPID), Open Food Facts, ZXing (cdn.jsdelivr.net).

**Spec:** `docs/superpowers/specs/2026-12-31-maison-nutrition-notifications-design.md`

## Global Constraints

- Rien n'est publié ni poussé sans l'accord de l'utilisateur ; revue du code puis de sécurité avant.
- `sw.js` : monter `CACHE` (sport-v5 → sport-v6) et ajouter chaque nouveau fichier à `COQUILLE`.
- Tester en démo (`http://localhost:8934/?demo`, serveur « sport-perso-static ») à 375 px ; la démo ne casse pas.
- Zones tactiles ≥ 44 px, texte ≥ 11 px, jetons de `style.css`, pas de lueur colorée ni de dégradé de texte.
- Jamais de clé VAPID privée ni de clé service Supabase côté client.
- Textes visibles nouveaux : proposés à l'utilisateur dans le message de fin, il valide.
- Un commit par tâche, message en français, terminé par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- App mise en arrière-plan pendant un effort ou un repos du circuit : au retour, le temps écoulé est décompté et l'étape suivante est la bonne (Task 3, test manuel « arrière-plan »).
- Séance maison relancée après fermeture de l'app : le circuit reprend à la première série non faite, pas au début (Task 3).
- Exercice jamais fait, ou fait avec moins de séries que prévu : la progression garde l'objectif du programme, sans flèche (Task 2, test `progression garde sans historique complet`).
- Produit scanné absent d'Open Food Facts ou sans calories : message clair, aucun ajout (Task 6).
- Rappel « séance » alors que la séance du jour est déjà enregistrée : aucune notification (Task 7, test SQL de la fonction de sélection).

---

### Task 1: Finitions de l'audit

**Files:**
- Modify: `style.css` (lignes 111-113 dégradé `.auth-brand .accent` ; 526, 545 lueurs `.cal-seg-sport`, `.dot-sport`), `extras.css`, `index.html` (« Énergie alimentaire »), textes avec « — » dans `index.html`, `app.js`, `coach.js`, `semaine.js`.

- [ ] **Step 1:** `.auth-brand .accent` : couleur unie `var(--green)`, retirer `background-clip`. Retirer les `box-shadow: 0 0 8px …` des lignes 526 et 545.
- [ ] **Step 2:** `#tdee-annuler`, `.b7-fill`, `.btn-copy` : `min-height: 44px` (et `min-width: 44px` pour `.b7-fill`), dans `extras.css`.
- [ ] **Step 3:** Repérer les 3 « Énergie alimentaire » dans `details.card.card-details` ; garder le premier, reformuler les deux autres (proposition dans le message de fin).
- [ ] **Step 4:** Remplacer les « — » des textes visibles par « : », « , » ou un point (pas dans les commentaires ni les valeurs vides affichées « — »).
- [ ] **Step 5:** Vérifier en démo à 375 px : `scrollWidth === 375`, aucun bouton visible < 44 px hors `.toggle-btn`, détecteur impeccable sans `gradient-text` ni `dark-glow`.
- [ ] **Step 6:** Commit « Finitions de l'audit : boutons, lueurs, dégradé, tirets ».

### Task 2: Règles pures (`regles.js`) et affichage en secondes

**Files:**
- Create: `regles.js`, `tests/regles.test.js`
- Modify: `index.html` (charger `regles.js` avant `app.js`), `sw.js` (`COQUILLE`), `app.js` (`resumeProgrammeMuscu`, rendu des séries, historique), `salle.js` (libellé « Répétitions »).

**Interfaces:**
- Produces:
  - `estEnSecondes(nom: string) -> boolean` : `/planche|chaise|gainage|superman|isom[ée]trique|tenue/i`.
  - `fmtObjectif(nom: string, n: number) -> string` : `"30 s"` si en secondes, sinon `"30"`.
  - `metTapis(kmh: number) -> number` : interpolation linéaire sur `[[0,1],[4,3.0],[5,3.5],[6,4.3],[8,8.3],[10,9.8],[12,11.5]]`, bornée à 0..12.
  - `objectifSemaine({ cible: number, nbSeries: number, enSecondes: boolean, der?: {sets:{reps:number}[]}, avant?: {sets:{reps:number}[]} }) -> { n: number, sens: "up"|"down"|"same" } | null` : pas = 5 si en secondes, sinon 2 ; `der` complet (≥ nbSeries séries) et toutes ≥ cible → cible + pas ; `der` et `avant` tous deux ratés (une série < cible) → cible − pas (min pas) ; sinon cible. Plafond `Math.floor(cible * 1.5)`. `null` si `cible <= 0`. Sans `der`, ou `der` incomplet et non raté deux fois : `{ n: cible, sens: "same" }`.
  - `dureeCardioSemaine({ prevue: number, faite?: number }) -> number` : `faite >= prevue` → `prevue + 1`, plafond `Math.floor(prevue * 1.5)` ; sinon `prevue`.

- [ ] **Step 1: Tests** dans `tests/regles.test.js` (`node:test`, `assert/strict`) :
  - `estEnSecondes("Planche latérale") === true`, `estEnSecondes("Squat au poids du corps") === false`, `estEnSecondes("Chaise contre le mur") === true`.
  - `fmtObjectif("Planche", 40) === "40 s"`, `fmtObjectif("Pompes", 10) === "10"`.
  - `metTapis(5) === 3.5`, `metTapis(7) ≈ 6.3` (±0.01), `metTapis(15) === 11.5`.
  - `objectifSemaine({cible:10,nbSeries:4,enSecondes:false,der:{sets:[10,11,10,12].map(r=>({reps:r}))}})` → `{n:12,sens:"up"}`.
  - planche : `{cible:30,nbSeries:3,enSecondes:true,der:{sets:[30,30,30]…}}` → `{n:35,sens:"up"}`.
  - plafond : `{cible:10,…der réussi}` répété ne dépasse jamais 15 (`cible` passée à 14 → 15).
  - deux ratés : `der` et `avant` avec une série à 8 sur cible 10 → `{n:8,sens:"down"}`.
  - `progression garde sans historique complet` : `der` avec 2 séries sur 4 prévues, toutes réussies → `{n:10,sens:"same"}` ; sans `der` → `{n:10,sens:"same"}`.
  - `dureeCardioSemaine({prevue:8,faite:8}) === 9`, `({prevue:10,faite:15}) === 11`, `({prevue:10,faite:5}) === 10`, `({prevue:10,faite:15})` répété plafonne à 15.
- [ ] **Step 2:** `node --test tests/` → FAIL (module absent).
- [ ] **Step 3:** Écrire `regles.js` (fonctions globales + `if (typeof module !== "undefined") module.exports = {…}`).
- [ ] **Step 4:** `node --test tests/` → PASS.
- [ ] **Step 5:** Brancher l'affichage : `resumeProgrammeMuscu` et les lignes du programme montrent `3 × 30 s` ; dans le formulaire de séance, le libellé du champ reps devient « Secondes » pour un exercice en secondes ; idem mode salle et historique.
- [ ] **Step 6:** Vérifier en démo (ajouter une Planche) : « 30 s » visible, aucune erreur console.
- [ ] **Step 7:** Commit « Règles pures testées, exercices en secondes affichés en s ».

### Task 3: Mode circuit (`circuit.js`)

**Files:**
- Create: `circuit.js`
- Modify: `index.html` (bouton `#circuit-ouvrir` « ▶ Mode circuit » sous `#salle-ouvrir`, script après `salle.js`), `extras.css` (styles `.circuit-*`), `sw.js` (`COQUILLE`), `salle.js` (exposer `window.jouerNotes`).

**Interfaces:**
- Consumes: `ouvrirPanneau(id, etiquette, fermer)`, `fermerPanneau(el)`, `garderEcranAllume()`, `nomExo(id)`, `prochaineSerie(apres)`, `resumeSeance()`, `persistMuscuDraft()`, `state.muscuSeries`, `state.muscuProgramme`, `state.programme`, `window.sonnerRepos`, `estEnSecondes`, `fmtObjectif`.
- Produces: `estSeanceMaison() -> boolean` (programme chargé dont `nom` commence par « Maison », ou toutes les séries à 0 kg et au moins une série) ; `ouvrirCircuit()`.

État persistant `LS_CIRCUIT = "sport_circuit"` : `{ i: number, phase: "effort"|"repos", debut?: ms, fin?: ms, pauseA?: ms }`.

- [ ] **Step 1:** `#circuit-ouvrir` visible seulement si `estSeanceMaison()` (mise à jour là où `#salle-ouvrir` l'est, après `renderSerieRows`).
- [ ] **Step 2:** Écran effort : nom, « Série k sur n · Tour t », objectif (`fmtObjectif`) ; en reps → chrono qui monte depuis `debut`, gros bouton « Fait » ; en secondes → compte à rebours jusqu'à `fin`, à 0 : bip, série validée, repos.
- [ ] **Step 3:** Écran repos : temps restant, « Ensuite : <nom> × <objectif> » ; à 0 : bip, `i` = série suivante non faite, phase effort, `debut = now` (ou `fin = now + secondes`).
- [ ] **Step 4:** Valider une série = `done = true`, `faitA = Date.now()`, `persistMuscuDraft()` ; repos 0 s → effort suivant immédiat.
- [ ] **Step 5:** Boutons Pause/Reprendre (décale `debut`/`fin` de la durée de pause), « Passer » (termine la phase), « ← Précédent ». Un rafraîchissement 250 ms recalcule tout depuis les heures ; `visibilitychange` repeint.
- [ ] **Step 6:** Réouverture : si `LS_CIRCUIT` existe et sa série n'est pas faite, reprendre ; sinon démarrer à `prochaineSerie(-1)` en phase effort.
- [ ] **Step 7:** Fin : `resumeSeance()` + « Enregistrer la séance » (`$("#muscu-save").click()`), effacer `LS_CIRCUIT`.
- [ ] **Step 8:** Vérifier en démo avec une séance à 0 kg (squat ×3 repos 5 s, planche 5 s) : enchaînement effort → Fait → repos → effort seul ; planche passe seule au repos ; masquer l'onglet 10 s pendant un repos puis revenir : l'étape suivante est la bonne ; recharger la page au milieu : reprise à la bonne série.
- [ ] **Step 9:** Commit « Mode circuit maison : repos puis effort enchaînés ».

### Task 4: Progression sans matériel

**Files:**
- Modify: `app.js` (`seriesDepuisProgramme`, `renderProgrammeJour`, `chargerProgrammeCardio`).

**Interfaces:**
- Consumes: `objectifSemaine`, `dureeCardioSemaine`, `estEnSecondes`, `state.dernieresPerfs[id].seances` (dates décroissantes), `lundiStr()`, `chargeUnique`.
- Produces: `objectifSemaineDansSeance(p, exerciceId) -> {n, sens} | null` (seulement si l'exercice n'a pas de charge : dernière séance sans `chargeUnique`, ou jamais fait avec poids 0).

- [ ] **Step 1:** `objectifSemaineDansSeance` : `der`, `avant` = séances avant `lundiStr()` ; appelle `objectifSemaine`.
- [ ] **Step 2:** `seriesDepuisProgramme` : pour ces exercices, `reps` et `cible` = `n`.
- [ ] **Step 3:** `renderProgrammeJour` : affiche `n` (avec « s ») et la flèche ↑ = ↓ comme pour les charges.
- [ ] **Step 4:** Cardio du programme (`c.type === "cardio"`) : durée = `dureeCardioSemaine({prevue: c.duree, faite})`, `faite` = durée de la dernière séance cardio de cet exercice avant lundi (requête `seances` type cardio, même `exercice_id`).
- [ ] **Step 5:** Vérifier en démo : séance maison chargée, reps pré-remplies = objectif ajusté, flèches visibles ; séances de salle inchangées.
- [ ] **Step 6:** Commit « Progression chaque semaine sans matériel ».

### Task 5: Tapis et repas rapides

**Files:**
- Modify: `index.html` (bouton « + Tapis » et petit formulaire minutes/vitesse dans la partie cardio de Séance ; bouton « Refaire comme hier » dans Nutrition), `app.js`, `nutrition.js`, `extras.css`.

**Interfaces:**
- Consumes: `metTapis`, `caloriesMET(met, poidsKg, dureeMin)`, `dernierPoids()`, `ajouterAuJour(kcal, prot, libelle)`, `nutritionDu(date)`, `retenirProduit(p)`.
- Produces: `exerciceTapis() -> Promise<string>` (id de l'exercice « Tapis », type cardio, créé si absent ; MET stocké 3.5).

- [ ] **Step 1:** Tapis : minutes (1-180), vitesse (0,5-12, pas 0,5) ; aperçu kcal en direct ; « Ajouter » enregistre une séance cardio du jour (même chemin que l'enregistrement cardio, avec la calorie calculée par `metTapis`), hors programme. En démo : marche aussi (données locales).
- [ ] **Step 2:** « Refaire comme hier » : copie calories et protéines d'hier sur le jour choisi ; `confirm` si le jour a déjà des calories ; désactivé si hier est vide.
- [ ] **Step 3:** Récents : retenir `portion` utilisée ; un toucher sur un récent ajoute directement avec cette quantité (toast avec le total) ; un petit bouton « Changer » ouvre la fiche.
- [ ] **Step 4:** Vérifier en démo : tapis 30 min à 5 km/h, 87 kg → ≈ 114 kcal (`caloriesMET(3.5, 87, 30)`), visible dans le bilan du jour ; « Refaire comme hier » ajoute les bonnes valeurs.
- [ ] **Step 5:** Commit « Tapis en un geste, repas d'hier et récents en un toucher ».

### Task 6: Scanner de code-barres

**Files:**
- Modify: `index.html` (bouton « Scanner » + `<video>` dans un panneau ; CSP `connect-src` + `https://world.openfoodfacts.org`), `nutrition.js`, `extras.css`.

**Interfaces:**
- Consumes: `montrerProduit({nom, kcal100, prot100, portion})`, `ouvrirPanneau`, `fermerPanneau`.
- Produces: `produitParCode(code: string) -> Promise<{nom,kcal100,prot100,portion} | null>`.

- [ ] **Step 1:** Caméra arrière (`getUserMedia({video:{facingMode:"environment"}})`). Lecture : `BarcodeDetector` (formats ean_13, ean_8, upc_a, upc_e) si présent, sinon `@zxing/browser` en version épinglée depuis cdn.jsdelivr.net avec `integrity`, chargé à la demande.
- [ ] **Step 2:** `produitParCode` : `GET https://world.openfoodfacts.org/api/v2/product/<code>?fields=product_name,brands,nutriments,serving_quantity` ; `null` si `status !== 1` ou kcal absentes.
- [ ] **Step 3:** Trouvé → fermer la caméra, `montrerProduit`. Introuvable → « Produit inconnu, cherche-le par son nom » et retour au champ de recherche. Caméra refusée → message et retour. Toujours arrêter les pistes vidéo en fermant.
- [ ] **Step 4:** Vérifier : `produitParCode("3017620422003")` renvoie Nutella ≈ 539 kcal ; code inexistant → `null` ; ouverture/fermeture du panneau sans piste vidéo restante (`MediaStreamTrack.readyState === "ended"`). Le scan réel n'est vérifiable que sur téléphone : le dire.
- [ ] **Step 5:** Commit « Scanner de code-barres dans Nutrition ».

### Task 7: Notifications push

**Files:**
- Create: migration Supabase `push_rappels` ; fonction Edge `rappels` (`supabase/functions/rappels/index.ts` gardé dans le dépôt).
- Modify: `config.js` (`VAPID_PUBLIC`), `sw.js` (événements `push` et `notificationclick`), `index.html` (section « Rappels » dans Profil), `app.js` ou nouveau `rappels.js` (abonnement, réglages), CSP `connect-src` inchangée (Supabase déjà autorisé).

**Interfaces:**
- Produces:
  - Table `push_abonnements(id uuid pk, user_id uuid → auth.users, endpoint text unique, p256dh text, auth text, cree_le timestamptz default now())`, RLS : l'utilisateur lit/écrit/supprime ses lignes.
  - Table `rappels_reglages(user_id uuid pk, seance bool default true, pesee bool default true, bilan bool default true)`, RLS idem.
  - Table `rappels_envoyes(user_id, type text, jour date, pk(user_id,type,jour))` : un rappel au plus par type et par jour.
  - Fonction SQL `rappels_a_envoyer(maintenant timestamptz) returns table(user_id uuid, type text)` (security definer, réservée au rôle service) : heure de Paris ; `seance` à 17 h si aucune séance aujourd'hui et séances faites cette semaine < nombre prévu ; `pesee` à 8 h si dernière pesée ≤ aujourd'hui − 3 ; `bilan` dimanche 19 h ; exclut les réglages coupés et `rappels_envoyes`.
  - Fonction Edge `rappels` : appelle `rappels_a_envoyer(now())`, envoie via `npm:web-push` avec les secrets `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUJET`, insère dans `rappels_envoyes`, supprime les abonnements qui répondent 404/410. Appel protégé par un secret partagé dans l'en-tête.
  - `pg_cron` : toutes les heures à la minute 0, `net.http_post` vers la fonction.

> Heure du rappel séance : la spec dit 17 h 30, mais le cron horaire ne tombe qu'à l'heure pile. **Mon choix :** cron toutes les 30 min, `seance` à 17 h 30.

- [ ] **Step 1:** Générer les clés VAPID (`npx web-push generate-vapid-keys`, dans le dossier scratchpad) ; demander à l'utilisateur de coller la clé privée dans les secrets Supabase lui-même (ne pas la taper ni l'afficher) ; publique dans `config.js`.
- [ ] **Step 2:** Migration (tables, RLS, fonction SQL). Test SQL : insérer une séance aujourd'hui pour l'utilisateur → `rappels_a_envoyer('<aujourd'hui> 17:30 Europe/Paris')` ne renvoie pas `seance` ; la supprimer → renvoie `seance` ; dernière pesée il y a 3 jours à 8 h → `pesee` ; ligne dans `rappels_envoyes` → plus rien. Annuler les données de test.
- [ ] **Step 3:** Fonction Edge + secret partagé ; déployer ; `get_advisors` sécurité sans nouvelle alerte.
- [ ] **Step 4:** Client : interrupteur « Rappels sur ce téléphone » (permission, `pushManager.subscribe({userVisibleOnly:true, applicationServerKey})`, upsert dans `push_abonnements`) ; 3 cases séance/pesée/bilan → `rappels_reglages`. iPhone hors écran d'accueil (`!navigator.standalone && /iPhone|iPad/`) : message d'installation. Masqué en démo.
- [ ] **Step 5:** `sw.js` : `push` → `showNotification(titre, {body, icon:"icons/icon-192.png", data:{tab}})` ; `notificationclick` → ouvre/focus l'app sur `?tab=<tab>`.
- [ ] **Step 6:** Vérifier : appel manuel de la fonction avec un type forcé (paramètre de test réservé au secret) → notification reçue dans le navigateur du PC ; `cron.job` présent. Sur téléphone : à faire par l'utilisateur, le dire.
- [ ] **Step 7:** Commit « Rappels push : séance, pesée, bilan ».

### Task 8: Vérification finale

- [ ] **Step 1:** `node --test tests/` → PASS.
- [ ] **Step 2:** Démo 375 px, tous les onglets : `scrollWidth === 375`, aucune erreur console, axe sans violation.
- [ ] **Step 3:** `sw.js` : `CACHE = "sport-v6"`, `COQUILLE` contient `regles.js`, `circuit.js` (et `rappels.js` s'il existe).
- [ ] **Step 4:** Revue du code (`code-review`) puis sécurité (`security-review`) avant toute publication ; attendre l'accord de l'utilisateur.
