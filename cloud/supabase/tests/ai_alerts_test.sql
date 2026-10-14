-- pgTAP: rode com `supabase test db`.
begin;
select plan(14);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.local');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

insert into public.ai_alerts (printer_id, score, snapshot_path, action_token_hash, file_name)
values ('seed-printer-ad5x', 0.52, 'u/seed-printer-ad5x/alerts/x.jpg', repeat('a', 64), 'cubo.gcode');

select is((select count(*)::int from public.ai_alerts), 1, 'dono vê o próprio alerta');
select is((select status from public.ai_alerts), 'open', 'status padrão é open');
select is((select file_name from public.ai_alerts), 'cubo.gcode', 'file_name guarda o arquivo da impressão');
select is((select owner_id from public.ai_alerts), '00000000-0000-0000-0000-0000000000a1'::uuid, 'owner_id usa auth.uid() por padrão');

select throws_ok(
  $$insert into public.ai_alerts (printer_id, score, status) values ('p', 0.1, 'qualquer')$$,
  '23514', null, 'status inválido é rejeitado');
select throws_ok(
  $$insert into public.ai_alerts (printer_id, score, resolved_by) values ('p', 0.1, 'robo')$$,
  '23514', null, 'resolved_by inválido é rejeitado');
select lives_ok(
  $$update public.ai_alerts set status = 'resolved', resolved_by = 'app', resolved_at = now(), action_token_hash = null$$,
  'dono atualiza o próprio alerta');

-- printer_status.ai_state
insert into public.printer_status (printer_id, state) values ('seed-printer-ad5x', 'printing');
select is((select ai_state from public.printer_status), 'off', 'ai_state padrão é off');
select lives_ok($$update public.printer_status set ai_state = 'watching', ai_score = 0.12$$, 'ai_state aceita watching');
select throws_ok($$update public.printer_status set ai_state = 'doido'$$, '23514', null, 'ai_state inválido é rejeitado');

-- jobs.kind aceita 'notify'
select lives_ok(
  $$insert into public.jobs (kind, requires, payload) values ('notify', 'notify', '{"test":true}'::jsonb)$$,
  'jobs.kind aceita notify');
select throws_ok(
  $$insert into public.jobs (kind, requires) values ('outro', 'x')$$,
  '23514', null, 'jobs.kind continua rejeitando valores desconhecidos');

-- Outro usuário não enxerga nada e não consegue alterar.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.ai_alerts), 0, 'RLS: outro usuário não vê ai_alerts');
select throws_ok(
  $$insert into public.ai_alerts (owner_id, printer_id, score) values ('00000000-0000-0000-0000-0000000000a1', 'p', 0.1)$$,
  '42501', null, 'RLS: não cria alerta em nome de outro dono');

select * from finish();
rollback;
