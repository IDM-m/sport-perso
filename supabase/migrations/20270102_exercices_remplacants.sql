-- Exercices de remplacement (3 par exercice, voir REMPLACANTS dans regles.js).
-- Ajoutés au catalogue de départ et au catalogue de chaque compte qui ne les a pas encore.
with nouveaux(nom, type, groupe_musculaire, met, suivi_record) as (values
  ('Pompes inclinées', 'muscu', 'pecs', 6, false),
  ('Pompes sur les genoux', 'muscu', 'pecs', 5, false),
  ('Pompes déclinées', 'muscu', 'pecs', 8, false),
  ('Écarté haltères', 'muscu', 'pecs', 3.5, false),
  ('Élévation latérale à la poulie', 'muscu', 'epaules', 3.5, false),
  ('Face pull', 'muscu', 'epaules', 3.5, false),
  ('Rotation externe à la poulie', 'muscu', 'epaules', 3, false),
  ('Soulevé de terre roumain', 'muscu', 'dos', 6, false),
  ('Bird dog', 'muscu', 'dos', 2.5, false),
  ('Tractions assistées', 'muscu', 'dos', 5, false),
  ('Planche sur les genoux', 'muscu', 'abdos', 2.5, false),
  ('Planche latérale sur les genoux', 'muscu', 'abdos', 2.5, false),
  ('Dead bug', 'muscu', 'abdos', 3, false),
  ('Pont fessier', 'muscu', 'jambes', 3.5, false),
  ('Fentes arrière', 'muscu', 'jambes', 4, false),
  ('Step-up sur chaise', 'muscu', 'jambes', 5, false),
  ('Mollets sur une jambe', 'muscu', 'jambes', 3, false),
  ('Squat sur chaise', 'muscu', 'jambes', 4, false),
  ('Burpees sans saut', 'mixte', 'full_body', 6, false),
  ('Jumping jacks sans saut', 'mixte', 'full_body', 4.5, false),
  ('Mountain climbers lents', 'mixte', 'full_body', 5, false),
  ('Marche rapide sur place', 'cardio', 'full_body', 4, false)
), modele as (
  insert into public.exercices_modele (nom, type, groupe_musculaire, met, suivi_record)
  select n.* from nouveaux n where not exists (select 1 from public.exercices_modele m where m.nom = n.nom)
  returning nom
)
insert into public.exercices (user_id, nom, type, groupe_musculaire, met, suivi_record)
select u.user_id, n.nom, n.type, n.groupe_musculaire, n.met, n.suivi_record
from nouveaux n cross join (select distinct user_id from public.exercices where user_id is not null) u
where not exists (select 1 from public.exercices e where e.user_id = u.user_id and e.nom = n.nom);
