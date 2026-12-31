# Séances maison, nutrition et notifications : design

Date : 31 décembre 2026. Projet : sport-perso (PWA vanilla JS + Supabase, Cloudflare Pages).

## Pourquoi

Le but de l'app est la perte de poids. Les jours sans salle, l'utilisateur s'entraîne à la maison
(corde, poids du corps, tapis qui ne s'incline pas). Il veut des séances maison qu'il peut suivre
sans réfléchir ni manipuler le téléphone, une progression chaque semaine même sans charge, un
moyen rapide de compter le tapis, une saisie des repas plus rapide, et des rappels qui le
sortent de sa journée.

## Ce qui est décidé par l'utilisateur

- Minuteur de circuit maison : repos puis effort enchaînés. Pour un exercice en reps, **chrono
  d'effort qui monte** (choix B) : il démarre à la fin du repos, l'utilisateur touche « Fait »,
  le repos suivant démarre.
- Notifications : **vraies notifications push, app fermée** (choix A), via un service dans
  Supabase. L'iPhone exige l'app installée sur l'écran d'accueil.
- Points retenus : 1 (minuteur), 2 (progression sans matériel), 3 (tapis), 4 (scanner),
  5 (repas rapides), 6 (notifications), 9 (finitions de l'audit).

## Non-objectifs

- Pas de minuteur à temps fixe (Tabata) pour les exercices en reps.
- Pas de changement des séances de salle ni du mode salle existant.
- Pas de nouvelle base d'aliments : Open Food Facts reste la source.

## Anti-objectifs (échec même si ça marche)

- Un minuteur qui oblige à regarder ou toucher l'écran pendant un exercice en secondes.
- Des notifications trop fréquentes ou envoyées alors que la séance est déjà faite.
- Perdre une séance en cours si l'app passe en arrière-plan (iOS la suspend souvent).

## 1. Mode circuit (séances maison)

- Un bouton « ▶ Mode circuit » à côté de « ▶ Mode salle » quand la séance chargée est une
  séance maison. *Mon choix* : séance maison = nom du programme qui commence par « Maison », ou
  toutes les séries à 0 kg.
- Plein écran, même panneau que le mode salle (`ouvrirPanneau`), un exercice à la fois, dans
  l'ordre des séries (les tours sont déjà écrits dans le programme).
- Déroulé d'un exercice :
  - **en reps** : chrono d'effort qui monte, gros bouton « Fait » → la série est validée
    (comme le ✓) et le repos de cette série démarre ;
  - **en secondes** : compte à rebours de la durée ; à zéro, bip + vibration, série validée,
    repos lancé sans toucher ;
  - **à la fin du repos** : bip, l'exercice suivant s'affiche et son chrono d'effort démarre seul.
- Pendant le repos : nom et objectif de l'exercice suivant (« Ensuite : Burpees × 8 »).
- Boutons : Pause / Reprendre, « Passer », « ← Précédent ». Écran allumé (Wake Lock, déjà
  utilisé par le mode salle).
- Les temps reposent sur une heure de fin gardée en localStorage (comme le chrono de repos
  actuel), pour survivre à la mise en arrière-plan.
- Fin du circuit : résumé (durée, calories) et « Enregistrer la séance », comme le mode salle.
- **Exercices en secondes** : *mon choix* : repérés par le nom (planche, planche latérale,
  chaise, gainage, superman tenu…), via une expression régulière comme `RE_MACHINE`. Partout
  dans l'app, ils s'affichent en « 30 s » au lieu de « 30 » (programme, séance, historique).

## 2. Progression chaque semaine sans matériel

- Même principe que `chargeSemaine` : calcul sur les séances avant lundi, figé toute la semaine.
- *Mon choix* pour la règle, par exercice sans charge :
  - toutes les séries faites à l'objectif ou plus → objectif + 2 reps (+ 5 s pour un exercice
    en secondes) ;
  - objectif raté 2 fois de suite → objectif − 2 reps (− 5 s) ;
  - sinon → on garde.
  - Plafond : +50 % de l'objectif du programme, pour ne pas étirer un circuit sans fin.
- Corde à sauter et cardio du programme : +1 min par semaine si la durée prévue a été faite
  la semaine d'avant, plafond +50 %.
- Affichage dans le programme avec les mêmes flèches ↑ = ↓ que les charges, et pré-remplissage
  des reps dans la séance.

## 3. Marche ou course sur tapis

- Bouton « + Tapis » dans l'onglet Séance (partie cardio). Champs : minutes et vitesse (km/h,
  0 à 12, le tapis ne s'incline pas).
- Calories : MET selon la vitesse (tableau ACSM : 4 km/h ≈ 3,0 ; 5 ≈ 3,5 ; 6 ≈ 4,3 ;
  8 ≈ 8,3 ; 10 ≈ 9,8 ; 12 ≈ 11,5, interpolé), avec `caloriesMET` existant.
- Enregistré comme une séance cardio du jour, sur un exercice « Tapis » créé si besoin. Ne
  compte pas comme séance du programme.

## 4. Scanner de code-barres

- Bouton « Scanner » dans Nutrition, à côté de la recherche par nom. Ouvre la caméra arrière.
- *Mon choix* : `BarcodeDetector` quand le navigateur l'a, sinon la bibliothèque ZXing chargée
  depuis cdn.jsdelivr.net (déjà autorisé par la CSP). L'iPhone n'a pas `BarcodeDetector`.
- Lecture du produit : API Open Food Facts par code
  (`world.openfoodfacts.org/api/v2/product/<code>`) → à ajouter dans `connect-src` de la CSP.
- Le produit trouvé arrive dans la fiche existante (`montrerProduit`) : quantité, puis
  « Ajouter au jour » ou « Garder en favori ». Produit inconnu : message clair et retour à la
  recherche par nom.

## 5. Repas plus rapides

- Favoris et 6 produits récents existent déjà.
- Ajout : bouton « Refaire comme hier » qui recopie les calories et protéines d'hier sur
  aujourd'hui (avec confirmation si aujourd'hui a déjà des calories).
- Un produit récent s'ajoute avec sa dernière quantité utilisée, en un toucher, sans repasser
  par la fiche (la fiche reste accessible pour changer la quantité).

## 6. Notifications push

- Dans Profil : interrupteur « Rappels sur ce téléphone » qui demande la permission et
  enregistre l'abonnement push. Sur iPhone non installé : message qui explique l'installation.
- Supabase :
  - table `push_abonnements` (user_id, endpoint, clés, créé le), protégée par RLS ;
  - clés VAPID : la publique dans `config.js`, la privée en secret Supabase ;
  - une fonction Edge `rappels` qui décide et envoie ;
  - `pg_cron` qui appelle la fonction toutes les heures.
- Le service worker affiche la notification et ouvre le bon onglet au toucher.
- *Mon choix* pour les rappels (heure de Paris) :
  - **Séance** à 17 h 30, seulement si aucune séance n'est faite aujourd'hui et que les séances
    de la semaine ne sont pas toutes faites ;
  - **Pesée** à 8 h, si aucune pesée depuis 3 jours ;
  - **Bilan** le dimanche à 19 h.
  - Chaque rappel peut être coupé dans Profil.

## 9. Finitions de l'audit

- Boutons de moins de 44 px hors séance : « Annuler » (ajustement TDEE), « incomplet /
  partiel ? » du bilan, « Copier » de Profil.
- Retirer les lueurs colorées (`box-shadow: 0 0 8px rgba(110,231,183…)`) et le dégradé du
  titre de connexion (couleur unie).
- « Énergie alimentaire » répété 3 fois dans les détails : garder une fois.
- Tirets longs « — » : remplacer dans les textes visibles par une ponctuation simple. Les
  nouveaux textes sont proposés à l'utilisateur, qui valide.

## Laissé au constructeur

- Découpage des fichiers (un `circuit.js` à côté de `salle.js` paraît naturel).
- Noms des colonnes, détails du tableau MET, style exact des écrans, dans le système visuel
  actuel (jetons de `style.css`).
- Ordre de livraison conseillé : 9, 1, 2, 3, 5, 4, 6 (du plus sûr au plus lourd).

## Contraintes

- Rien n'est publié sans l'accord de l'utilisateur ; revue du code et de sécurité avant.
- Monter la version du cache du service worker à chaque publication.
- Tester en démo (`?demo`) à 375 px ; la démo ne doit pas casser.
- Ne jamais exposer la clé VAPID privée ni la clé service de Supabase côté client.
