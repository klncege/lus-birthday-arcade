-- ============================================================
-- Add station s12: Demonstrate Synesthesia
-- Run in Supabase → SQL Editor → New query → Run
-- Idempotent: safe to re-run.
-- ============================================================

-- Extend the questions.type whitelist to include 'color-pick'
alter table public.questions drop constraint if exists questions_type_check;
alter table public.questions add constraint questions_type_check
  check (type in (
    'mcq','slider','rank','trait','cat','photo-pick','fuzzy-text',
    'grid-pick','blind-rank','photo-sort','ai-spot','color-pick'
  ));

insert into public.stations (id, icon, name, description, ready, sort_order, config)
values ('s12', '🎨', 'Demonstrate Synesthesia', 'Match each object to its exact colour', true, 11, '{}'::jsonb)
on conflict (id) do update set
  icon = excluded.icon,
  name = excluded.name,
  description = excluded.description,
  ready = excluded.ready,
  sort_order = excluded.sort_order;

delete from public.questions where station_id = 's12';

insert into public.questions (station_id, type, prompt, sub, payload, sort_order) values
  ('s12', 'color-pick', 'Frankfurt winter sky',
   'Not the dramatic one. The everyday one.',
   '{"correct":"grey-medium","xp_per_correct":25}'::jsonb, 0),

  ('s12', 'color-pick', 'A Sarti Spritz on the bar',
   'The aperitivo. Not the bottle — the glass with prosecco.',
   '{"correct":"pink-medium","xp_per_correct":25}'::jsonb, 1),

  ('s12', 'color-pick', 'A jug of sangria on a hot afternoon',
   'Red wine + fruit + brandy.',
   '{"correct":"red-burgundy","xp_per_correct":25}'::jsonb, 2);
