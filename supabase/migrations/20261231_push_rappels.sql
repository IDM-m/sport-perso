-- Rappels push : abonnements des téléphones, réglages, journal d'envoi, configuration privée,
-- choix des rappels à envoyer, et appel de la fonction Edge « rappels » toutes les 30 minutes.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table public.push_abonnements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  cree_le timestamptz not null default now()
);
alter table public.push_abonnements enable row level security;
create policy "abonnements : les siens" on public.push_abonnements
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index push_abonnements_user on public.push_abonnements(user_id);

create table public.rappels_reglages (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  seance boolean not null default true,
  pesee boolean not null default true,
  bilan boolean not null default true
);
alter table public.rappels_reglages enable row level security;
create policy "réglages : les siens" on public.rappels_reglages
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Un rappel au plus par type et par jour. Écrit par la fonction Edge seulement.
create table public.rappels_envoyes (
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null,
  jour date not null,
  primary key (user_id, type, jour)
);
alter table public.rappels_envoyes enable row level security;
revoke all on table public.rappels_envoyes from anon, authenticated;

-- Configuration privée (clés VAPID créées par la fonction, secret d'appel créé ici).
-- RLS sans politique : seul le rôle service la lit.
create table public.push_config (
  id smallint primary key default 1 check (id = 1),
  vapid_public text,
  vapid_private text,
  cron_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
alter table public.push_config enable row level security;
revoke all on table public.push_config from anon, authenticated; -- clés privées : rôle service seulement
insert into public.push_config default values;

-- Clé publique VAPID, la seule chose que le téléphone doit connaître.
create function public.vapid_public() returns text
language sql stable security definer set search_path = '' as $$
  select vapid_public from public.push_config where id = 1
$$;
revoke all on function public.vapid_public() from public, anon;
grant execute on function public.vapid_public() to authenticated;

-- Rappels dus à l'instant donné (heure de Paris) pour les utilisateurs abonnés.
--   seance : 17 h 30, si aucune séance aujourd'hui et objectif de la semaine pas atteint
--   pesee  : 8 h, si la dernière pesée date d'au moins 3 jours (ou s'il n'y en a jamais eu)
--   bilan  : dimanche 19 h
create function public.rappels_a_envoyer(maintenant timestamptz)
returns table(user_id uuid, type text)
language sql stable security definer set search_path = '' as $$
  with ici as (
    select (maintenant at time zone 'Europe/Paris') as t
  ), c as (
    select t::date as jour, t::time as heure, extract(isodow from t)::int as dow,
           date_trunc('week', t)::date as lundi
    from ici
  ), abonnes as (
    select distinct a.user_id, coalesce(r.seance, true) as seance, coalesce(r.pesee, true) as pesee, coalesce(r.bilan, true) as bilan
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
  )
  select d.user_id, d.type from dus d, c
  where not exists (select 1 from public.rappels_envoyes e where e.user_id = d.user_id and e.type = d.type and e.jour = c.jour)
$$;
revoke all on function public.rappels_a_envoyer(timestamptz) from public, anon, authenticated;
grant execute on function public.rappels_a_envoyer(timestamptz) to service_role;

-- Toutes les 30 minutes : la fonction Edge décide et envoie. Le secret est lu dans la base au moment de l'appel.
select cron.schedule('rappels-push', '0,30 * * * *', $$
  select net.http_post(
    url := 'https://robrtprxqqmlzogymrps.supabase.co/functions/v1/rappels',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select cron_secret from public.push_config where id = 1)),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000 -- le premier appel de la fonction peut dépasser 5 s
  );
$$);
