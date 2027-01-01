-- Rappel repas : à 20 h 30 (heure de Paris), si aucune calorie n'est notée ce jour-là.
alter table public.rappels_reglages add column repas boolean not null default true;

create or replace function public.rappels_a_envoyer(maintenant timestamptz)
returns table(user_id uuid, type text)
language sql stable security definer set search_path = '' as $$
  with ici as (
    select (maintenant at time zone 'Europe/Paris') as t
  ), c as (
    select t::date as jour, t::time as heure, extract(isodow from t)::int as dow,
           date_trunc('week', t)::date as lundi
    from ici
  ), abonnes as (
    select distinct a.user_id, coalesce(r.seance, true) as seance, coalesce(r.pesee, true) as pesee, coalesce(r.bilan, true) as bilan, coalesce(r.repas, true) as repas
    from public.push_abonnements a left join public.rappels_reglages r on r.user_id = a.user_id
  ), dus as (
    select ab.user_id, 'seance'::text as type from abonnes ab, c
    where ab.seance and c.heure >= '17:30' and c.heure < '18:00'
      and not exists (select 1 from public.seances s where s.user_id = ab.user_id and s.date = c.jour)
      and (select count(*) from public.seances s where s.user_id = ab.user_id and s.date >= c.lundi and s.programme_jour is not null)
          < coalesce((select p.objectif_seances_semaine from public.profil p where p.user_id = ab.user_id), 4)
    union all
    select ab.user_id, 'pesee' from abonnes ab, c
    where ab.pesee and c.heure >= '08:00' and c.heure < '08:30'
      and coalesce((select max(p.date) from public.poids p where p.user_id = ab.user_id), '-infinity'::date) <= c.jour - 3
    union all
    select ab.user_id, 'bilan' from abonnes ab, c
    where ab.bilan and c.dow = 7 and c.heure >= '19:00' and c.heure < '19:30'
    union all
    select ab.user_id, 'repas' from abonnes ab, c
    where ab.repas and c.heure >= '20:30' and c.heure < '21:00'
      and not exists (select 1 from public.nutrition_jour n where n.user_id = ab.user_id and n.date = c.jour and n.calories > 0)
  )
  select d.user_id, d.type from dus d, c
  where not exists (select 1 from public.rappels_envoyes e where e.user_id = d.user_id and e.type = d.type and e.jour = c.jour)
$$;
revoke all on function public.rappels_a_envoyer(timestamptz) from public, anon, authenticated;
grant execute on function public.rappels_a_envoyer(timestamptz) to service_role;
