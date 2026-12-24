-- pgTAP: rode com `supabase test db`.
begin;
select plan(8);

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

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c2","role":"authenticated"}';
select lives_ok(
  $$insert into public.printer_status (printer_id, state) values ('seed-printer-exemplo', 'printing')
    on conflict (owner_id, printer_id) do update set state = excluded.state$$,
  'conta 2 grava o status da impressora com o mesmo id');
select is((select state from public.printer_status where printer_id = 'seed-printer-exemplo'), 'printing', 'conta 2 vê só o próprio status');

-- Feedback: só a Edge Function grava (service role). Pelo app ninguém lê nem insere direto,
-- senão o limite de relatos da função seria burlado pela API REST.
select throws_ok($$select count(*) from public.feedback$$, '42501', null, 'app não lê feedback');
select throws_ok(
  $$insert into public.feedback (kind, message) values ('ideia', 'Modo escuro no PDF')$$,
  '42501', null, 'app não insere feedback direto');
select throws_ok(
  $$insert into public.feedback (owner_id, kind, message) values ('00000000-0000-0000-0000-0000000000c1', 'outro', 'x')$$,
  '42501', null, 'não insere em nome de outra conta');

reset role;
select throws_ok(
  $$insert into public.feedback (owner_id, kind, message) values ('00000000-0000-0000-0000-0000000000c1', 'outro', '')$$,
  '23514', null, 'mensagem vazia é recusada');
select lives_ok(
  $$insert into public.feedback (owner_id, kind, message, platform) values ('00000000-0000-0000-0000-0000000000c1', 'problema', 'O PDF não abre', 'android')$$,
  'a função (service role) grava');

select * from finish();
rollback;
