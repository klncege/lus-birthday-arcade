-- ============================================================
-- Lu's Birthday Arcade — Supabase schema
-- Run this in the Supabase SQL editor on a fresh project.
-- ============================================================

-- ---------- extensions ----------
create extension if not exists "pgcrypto";

-- ---------- tables ----------

create table if not exists public.players (
  id           uuid primary key default gen_random_uuid(),
  display_name text not null,
  emoji        text default '🎉',
  created_at   timestamptz not null default now()
);

create table if not exists public.stations (
  id              text primary key,        -- 's1' .. 's10'
  icon            text,
  name            text not null,
  description     text,
  ready           boolean not null default true,
  sort_order      int not null default 0,
  config          jsonb not null default '{}'::jsonb   -- per-station extras
);

create table if not exists public.questions (
  id           uuid primary key default gen_random_uuid(),
  station_id   text not null references public.stations(id) on delete cascade,
  type         text not null check (type in ('mcq','slider','rank','trait','cat','photo-pick','fuzzy-text','grid-pick','blind-rank','photo-sort','ai-spot','color-pick')),
  prompt       text not null,
  sub          text,
  media_url    text,                       -- spotify track id, image url, etc.
  payload      jsonb not null default '{}'::jsonb,
  sort_order   int not null default 0
);

create table if not exists public.options (
  id           uuid primary key default gen_random_uuid(),
  question_id  uuid not null references public.questions(id) on delete cascade,
  label        text not null,
  is_correct   boolean not null default false,
  sort_order   int not null default 0,
  payload      jsonb not null default '{}'::jsonb
);

create table if not exists public.presents (
  id          text primary key,            -- 'p1' .. 'p8'
  emoji       text,
  name        text not null,
  price       int not null check (price >= 0),
  sort_order  int not null default 0,
  visible     boolean not null default true
);

create table if not exists public.attempts (
  id             uuid primary key default gen_random_uuid(),
  player_id      uuid not null references public.players(id) on delete cascade,
  station_id     text not null references public.stations(id) on delete cascade,
  score          int not null default 0,
  coins_awarded  int not null default 0,
  details        jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  unique (player_id, station_id)           -- one completion per station per player
);

create table if not exists public.responses (
  id           uuid primary key default gen_random_uuid(),
  attempt_id   uuid not null references public.attempts(id) on delete cascade,
  question_id  uuid references public.questions(id) on delete set null,
  option_id    uuid references public.options(id) on delete set null,
  raw          jsonb,
  created_at   timestamptz not null default now()
);

create table if not exists public.purchases (
  id           uuid primary key default gen_random_uuid(),
  player_id    uuid not null references public.players(id) on delete cascade,
  present_id   text not null references public.presents(id) on delete cascade,
  redeemed_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (player_id, present_id)           -- a player can own each present once
);

-- ---------- views ----------

create or replace view public.player_coins as
  select p.id as player_id,
         coalesce((select sum(a.coins_awarded) from public.attempts a where a.player_id = p.id), 0)
       - coalesce((select sum(pr.price) from public.purchases pu join public.presents pr on pr.id = pu.present_id where pu.player_id = p.id), 0)
         as coins
  from public.players p;

create or replace view public.leaderboard as
  select p.id,
         p.display_name,
         p.emoji,
         pc.coins,
         (select count(*) from public.attempts a where a.player_id = p.id) as stations_done,
         p.created_at
  from public.players p
  join public.player_coins pc on pc.player_id = p.id
  order by pc.coins desc, stations_done desc, p.created_at asc;

-- ---------- storage bucket for media ----------

insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

-- public read on the media bucket
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='media public read') then
    create policy "media public read" on storage.objects for select using (bucket_id = 'media');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='media anon write') then
    create policy "media anon write" on storage.objects for insert with check (bucket_id = 'media');
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='media anon update') then
    create policy "media anon update" on storage.objects for update using (bucket_id = 'media');
  end if;
end$$;

-- ---------- row-level security ----------
-- Party-mode policy: anyone with the link can read everything and write their own
-- attempts/purchases/players. Tighten later if you make it public.

alter table public.players     enable row level security;
alter table public.stations    enable row level security;
alter table public.questions   enable row level security;
alter table public.options     enable row level security;
alter table public.attempts    enable row level security;
alter table public.responses   enable row level security;
alter table public.presents    enable row level security;
alter table public.purchases   enable row level security;

-- public read on all content + state
do $$
declare t text;
begin
  for t in select unnest(array['players','stations','questions','options','attempts','responses','presents','purchases']) loop
    execute format('drop policy if exists "%s read" on public.%I', t, t);
    execute format('create policy "%s read" on public.%I for select using (true)', t, t);
  end loop;
end$$;

-- anon can insert players, attempts, responses, purchases
do $$
declare t text;
begin
  for t in select unnest(array['players','attempts','responses','purchases']) loop
    execute format('drop policy if exists "%s insert" on public.%I', t, t);
    execute format('create policy "%s insert" on public.%I for insert with check (true)', t, t);
  end loop;
end$$;

-- anon can update purchases (mark redeemed) and players (rename/emoji)
drop policy if exists "purchases update" on public.purchases;
create policy "purchases update" on public.purchases for update using (true) with check (true);

drop policy if exists "players update" on public.players;
create policy "players update" on public.players for update using (true) with check (true);

-- delete only via service role (admin script) — no anon delete policy
-- ============================================================
