-- pgTAP: rode com `supabase test db`.
begin;
select plan(6);

insert into auth.users (id, instance_id, aud, role, email)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local');

insert into public.agents (id, owner_id, name, platform)
values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'PC', 'win32');

select is((select watch_folders from public.agents), null, 'watch_folders começa nulo (padrão do agente)');
select is((select watch_folders_active from public.agents), '[]'::jsonb, 'watch_folders_active começa vazio');

select lives_ok(
  $$update public.agents set watch_folders = '[{"path":"%TEMP%\x","source":"folder","recursive":false}]'::jsonb$$,
  'lista com um item é aceita');

select lives_ok(
  $$update public.agents set watch_folders = '[]'::jsonb$$,
  'lista vazia é aceita (não vigiar nada)');

select throws_ok(
  $$update public.agents set watch_folders = '{"path":"x"}'::jsonb$$,
  '23514', null, 'objeto no lugar de lista é rejeitado');

select throws_ok(
  $$update public.agents set watch_folders = (select jsonb_agg('{"path":"C:\a","source":"folder"}'::jsonb) from generate_series(1, 21))$$,
  '23514', null, 'mais de 20 itens é rejeitado');

select * from finish();
rollback;
