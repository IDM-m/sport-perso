# Choix d'exercice en un toucher dans les séances

## Pourquoi
Dans les séances toutes faites, changer un exercice doit être simple et immédiat, et ne
proposer que des exercices équivalents. Les remplaçants existent déjà (3 par exercice,
`REMPLACANTS` dans regles.js) mais seulement en mode salle et circuit, repliés derrière un bouton.

## Ce qu'on fait
- Onglet Séance : sous le nom de chaque exercice, une rangée de boutons. Le premier est
  l'exercice prévu par le programme, sélectionné ; les autres sont ses équivalents.
  Un toucher remplace l'exercice pour les séries pas encore faites.
- Mode salle et mode circuit : la même rangée, visible tout de suite (plus de bouton replié).
- Pour la séance du jour seulement : le programme ne change pas. Revenir à l'exercice prévu
  rend sa charge, ses reps et son objectif (`remplacerSeries`).
- Pas de rangée quand l'exercice n'a pas d'équivalent connu ou quand toutes ses séries sont faites.

## Non-objectifs
- Pas de recherche ni de filtre sur les 90 exercices (la liste déroulante complète reste).
- Pas de changement du programme enregistré.

## Approches envisagées
1. Rangée de boutons visible (retenue) : un toucher, on voit les choix sans chercher.
2. Bouton « Changer » qui ouvre une fenêtre : un toucher de plus, rien gagné.
3. Garder le bloc replié : c'est ce qui n'était pas assez facile.

## Laissé au builder
Style des boutons (compact, retour à la ligne sur mobile), texte des étiquettes (à valider).
