-- pgTAP: rode com `supabase test db`.
begin;
select plan(10);

insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local'),
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@test.local');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

insert into public.sliced_files (source, file_name, project_name, storage_path, materials, hours, sha256, size_bytes)
values ('flash-studio', '9004.3mf', 'bia_ajustado', '00000000-0000-0000-0000-0000000000a1/abc.3mf',
        '[{"tool":0,"grams":10.86,"type":"PLA","colorHex":"#161616"}]'::jsonb, 0.53, 'abc', 727000);

select is((select count(*)::int from public.sliced_files), 1, 'dono vê o próprio fatiado');
select is((select owner_id from public.sliced_files where sha256 = 'abc'),
  '00000000-0000-0000-0000-0000000000a1'::uuid, 'owner_id usa auth.uid() por padrão');
select is((select warnings from public.sliced_files where sha256 = 'abc'), '[]'::jsonb, 'warnings começa vazio');

select throws_ok(
  $$insert into public.sliced_files (source, file_name, storage_path, sha256, size_bytes)
    values ('folder', 'outro.3mf', 'x', 'abc', 1)$$,
  '23505', null, 'mesmo sha256 do mesmo dono falha (unique)');

select throws_ok(
  $$insert into public.sliced_files (source, file_name, storage_path, sha256, size_bytes)
    values ('cura', 'a.3mf', 'x', 'def', 1)$$,
  '23514', null, 'source desconhecida é rejeitada');

select lives_ok(
  $$insert into public.sliced_files (source, file_name, storage_path, sha256, size_bytes)
    values ('moonraker', 'Benchy.gcode', 'x', 'mnr', 1)$$,
  'source moonraker é aceita');

-- Outro usuário não lê nem insere em nome do primeiro.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.sliced_files), 0, 'RLS: outro usuário não vê o fatiado');
select throws_ok(
  $$insert into public.sliced_files (owner_id, source, file_name, storage_path, sha256, size_bytes)
    values ('00000000-0000-0000-0000-0000000000a1', 'folder', 'x.3mf', 'x', 'zzz', 1)$$,
  '42501', null, 'RLS: outro usuário não insere em nome do dono');
-- O mesmo sha256 em outro dono é permitido (a unicidade é por dono).
select lives_ok(
  $$insert into public.sliced_files (source, file_name, storage_path, sha256, size_bytes)
    values ('folder', 'x.3mf', 'x', 'abc', 1)$$,
  'o mesmo sha256 em outro dono é permitido');

reset role;
select results_eq(
  $$select public, file_size_limit from storage.buckets where id = 'sliced-files'$$,
  $$values (false, 52428800::bigint)$$, 'bucket sliced-files é privado e de 50 MB');

select * from finish();
rollback;
