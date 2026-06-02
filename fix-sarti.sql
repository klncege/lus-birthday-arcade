-- Quick patch: update Sarti Spritz correct answer from magenta to pink.
update public.questions
set payload = jsonb_set(payload, '{correct}', '"pink-medium"')
where station_id = 's12'
  and prompt = 'A Sarti Spritz on the bar';
