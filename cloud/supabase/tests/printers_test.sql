-- pgTAP: rode com `supabase test db`.
begin;
select plan(11);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.local');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

insert into public.printer_status (printer_id, state, progress, file_name)
values ('seed-printer-ad5x', 'printing', 0.42, 'benchy.3mf');

insert into public.print_history (printer_id, file_name, started_at, result, grams)
values ('seed-printer-ad5x', 'benchy.3mf', now() - interval '2 hours', 'completed', '[{"tool":0,"grams":12.5}]'::jsonb);

select is((select count(*)::int from public.printer_status), 1, 'dono vê o próprio printer_status');
select is((select owner_id from public.printer_status where printer_id = 'seed-printer-ad5x'),
  '00000000-0000-0000-0000-0000000000a1'::uuid, 'owner_id usa auth.uid() por padrão');
select is((select count(*)::int from public.print_history), 1, 'dono vê o próprio print_history');

select results_eq(
  $$select result, deducted, (grams -> 0 ->> 'grams')::numeric from public.print_history where printer_id = 'seed-printer-ad5x'$$,
  $$values ('completed'::text, false, 12.5::numeric)$$, 'insert/consulta de print_history');

-- check de jobs.kind aceita 'printer'.
select lives_ok(
  $$insert into public.jobs (kind, requires, payload) values ('printer', 'printer:seed-printer-ad5x', '{"action":"pause"}'::jsonb)$$,
  'jobs.kind aceita printer');
select throws_ok(
  $$insert into public.jobs (kind, requires) values ('outro', 'x')$$,
  '23514', null, 'jobs.kind continua rejeitando valores desconhecidos');

-- Outro usuário não enxerga nada.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.printer_status), 0, 'RLS: outro usuário não vê printer_status');
select is((select count(*)::int from public.print_history), 0, 'RLS: outro usuário não vê print_history');

-- Bucket cams: privado, 2 MB, só JPEG.
reset role;
select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'cams'$$,
  $$values (false, 2097152::bigint, array['image/jpeg']::text[])$$, 'bucket cams é privado, 2 MB e só image/jpeg');

-- Realtime: o tópico precisa começar com `printer:<uid do usuário>:`.
select ok(
  exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'SELECT'
            and policyname like 'printer:%' and qual like '%auth.uid()%'),
  'policy de leitura do broadcast confere o uid no tópico');
select ok(
  exists (select 1 from pg_policies where schemaname = 'realtime' and tablename = 'messages' and cmd = 'INSERT'
            and policyname like 'printer:%' and with_check like '%auth.uid()%'),
  'policy de envio do broadcast confere o uid no tópico');

select * from finish();
rollback;
