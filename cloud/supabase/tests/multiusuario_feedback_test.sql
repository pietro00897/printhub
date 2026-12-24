-- pgTAP: rode com `supabase test db`.
begin;
select plan(9);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c1@test.local'),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c2@test.local');

set local role authenticated;

-- Duas contas com a mesma impressora de exemplo não colidem no status ao vivo.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
select lives_ok(
  $$insert into public.printer_status (printer_id, state) values ('seed-printer-exemplo', 'idle')
    on conflict (owner_id, printer_id) do update set state = excluded.state$$,
  'conta 1 grava o status da impressora de exemplo');
insert into public.feedback (kind, message, platform, errors) values ('problema', 'O PDF não abre', 'android', '[]'::jsonb);

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select lives_ok(
  $$insert into public.printer_status (printer_id, state) values ('seed-printer-exemplo', 'printing')
    on conflict (owner_id, printer_id) do update set state = excluded.state$$,
  'conta 2 grava o status da impressora com o mesmo id');
select is((select state from public.printer_status where printer_id = 'seed-printer-exemplo'), 'printing', 'conta 2 vê só o próprio status');

-- Feedback: ninguém lê pelo app, nem o próprio; ninguém insere em nome de outra conta.
select is((select count(*)::int from public.feedback), 0, 'RLS: outra conta não lê feedback');
select lives_ok($$insert into public.feedback (kind, message) values ('ideia', 'Modo escuro no PDF')$$, 'conta insere o próprio feedback');
select is((select count(*)::int from public.feedback), 0, 'RLS: nem o próprio feedback volta para o app');
select throws_ok(
  $$insert into public.feedback (owner_id, kind, message) values ('00000000-0000-0000-0000-0000000000c1', 'outro', 'x')$$,
  '42501', null, 'RLS: não insere em nome de outra conta');
select throws_ok(
  $$insert into public.feedback (kind, message, status) values ('outro', 'x', 'resolvido')$$,
  '42501', null, 'RLS: não insere já como resolvido');
select throws_ok(
  $$insert into public.feedback (kind, message) values ('outro', '')$$,
  '23514', null, 'mensagem vazia é recusada');

select * from finish();
rollback;
