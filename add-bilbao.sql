-- ============================================================
-- Add station s11: Bilbao & San Sebastián
-- Run in Supabase → SQL Editor → Run
-- Idempotent: safe to re-run after edits (wipes old s11 questions first).
-- ============================================================

insert into public.stations (id, icon, name, description, ready, sort_order, config)
values ('s11', '🇪🇸', 'Bilbao & San Sebastián', 'Pop quiz about our holiday', true, 10, '{}'::jsonb)
on conflict (id) do update set
  icon = excluded.icon,
  name = excluded.name,
  description = excluded.description,
  ready = excluded.ready,
  sort_order = excluded.sort_order;

delete from public.questions where station_id = 's11';

do $$
declare
  q1 uuid; q2 uuid; q3 uuid; q4 uuid; q5 uuid;
begin
  -- Q1
  insert into public.questions (station_id, type, prompt, sub, payload, sort_order)
  values ('s11', 'mcq',
    'Which famous museum is in Bilbao?',
    'Kind of hard to miss — you can see it from the river.',
    '{"xp_per_correct":15}'::jsonb, 0)
  returning id into q1;
  insert into public.options (question_id, label, is_correct, sort_order) values
    (q1, 'Museo del Prado',         false, 0),
    (q1, 'Guggenheim Museum',       true,  1),
    (q1, 'Tate Bilbao',             false, 2),
    (q1, 'Picasso Museum Bilbao',   false, 3);

  -- Q2
  insert into public.questions (station_id, type, prompt, sub, payload, sort_order)
  values ('s11', 'mcq',
    'What dessert is San Sebastián world-famous for?',
    'Invented at La Viña restaurant in 1990. Yes — the burnt-on-top one.',
    '{"xp_per_correct":15}'::jsonb, 1)
  returning id into q2;
  insert into public.options (question_id, label, is_correct, sort_order) values
    (q2, 'Crema Catalana',           false, 0),
    (q2, 'Burnt Basque cheesecake',  true,  1),
    (q2, 'Tarta de Santiago',        false, 2),
    (q2, 'Churros con chocolate',    false, 3);

  -- Q3
  insert into public.questions (station_id, type, prompt, sub, payload, sort_order)
  values ('s11', 'mcq',
    'The Guggenheim Bilbao has two famous giant animal sculptures outside. Which animals are they?',
    'One greets you at the entrance covered in flowers, the other looms over the river.',
    '{"xp_per_correct":15}'::jsonb, 2)
  returning id into q3;
  insert into public.options (question_id, label, is_correct, sort_order) values
    (q3, 'A bull and an octopus',  false, 0),
    (q3, 'A dog and a spider',     true,  1),
    (q3, 'A horse and a swan',     false, 2),
    (q3, 'A cat and a flamingo',   false, 3);

  -- Q4
  insert into public.questions (station_id, type, prompt, sub, payload, sort_order)
  values ('s11', 'mcq',
    'San Sebastián holds a near-world-record for one of these. Which?',
    null,
    '{"xp_per_correct":15}'::jsonb, 3)
  returning id into q4;
  insert into public.options (question_id, label, is_correct, sort_order) values
    (q4, 'Most techno clubs per capita',                  false, 0),
    (q4, 'Most Michelin-starred restaurants per capita',  true,  1),
    (q4, 'Most döner shops per capita',                   false, 2),
    (q4, 'Most biergartens with sea view per capita',     false, 3);

  -- Q5
  insert into public.questions (station_id, type, prompt, sub, payload, sort_order)
  values ('s11', 'mcq',
    'What is the name of the famous crescent-shaped beach in central San Sebastián?',
    'Often listed among the most beautiful urban beaches in Europe.',
    '{"xp_per_correct":15}'::jsonb, 4)
  returning id into q5;
  insert into public.options (question_id, label, is_correct, sort_order) values
    (q5, 'La Malvarrosa',   false, 0),
    (q5, 'La Concha',       true,  1),
    (q5, 'La Caleta',       false, 2),
    (q5, 'La Barceloneta',  false, 3);
end$$;
