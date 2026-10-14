-- pgTAP: rode com `supabase test db`.
begin;
select plan(11);

insert into auth.users (id, instance_id, aud, role, email)
values ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@test.local');

insert into public.agents (id, owner_id, name, platform)
values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'PC', 'win32');

insert into public.jobs (id, owner_id, kind, requires, created_at) values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a1', 'slice', 'slice:orca', now() - interval '3 hours'),
  ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-0000000000a1', 'slice', 'slice:orca', now() - interval '2 hours'),
  ('00000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-0000000000a1', 'slice', 'slice:orca-flashforge', now() - interval '1 hour');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';

select is((select id from public.claim_job('00000000-0000-0000-0000-0000000000b1', array['slice:orca'])),
  '00000000-0000-0000-0000-000000000001'::uuid, 'claim devolve o job mais antigo');

select is((select id from public.claim_job('00000000-0000-0000-0000-0000000000b1', array['slice:orca'])),
  '00000000-0000-0000-0000-000000000002'::uuid, 'segundo claim devolve o próximo');

select is((select count(*)::int from public.claim_job('00000000-0000-0000-0000-0000000000b1', array['slice:orca'])),
  0, 'requires fora de p_caps não é pego');

select is((select status from public.jobs where id = '00000000-0000-0000-0000-000000000001'),
  'running', 'job pego fica running');

-- Agente pausado no app não pega nada, e volta a pegar quando retomado.
update public.agents set paused = true where id = '00000000-0000-0000-0000-0000000000b1';
select is((select count(*)::int from public.claim_job('00000000-0000-0000-0000-0000000000b1', array['slice:orca-flashforge'])),
  0, 'agente pausado não pega job');
update public.agents set paused = false where id = '00000000-0000-0000-0000-0000000000b1';
select is((select id from public.claim_job('00000000-0000-0000-0000-0000000000b1', array['slice:orca-flashforge'])),
  '00000000-0000-0000-0000-000000000003'::uuid, 'agente retomado volta a pegar jobs');
-- devolve o job 3 para a fila (o teste de 24 h abaixo espera queued)
update public.jobs set status = 'queued', agent_id = null where id = '00000000-0000-0000-0000-000000000003';

-- Heartbeat vencido: job 1 com attempts 1 volta para a fila; job 2 com attempts 3 falha.
update public.jobs set heartbeat_at = now() - interval '4 minutes' where id in
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002');
update public.jobs set attempts = 3 where id = '00000000-0000-0000-0000-000000000002';

select ok(public.requeue_stale_jobs() >= 2, 'requeue conta os jobs afetados');

select results_eq(
  $$select status, agent_id is null from public.jobs where id = '00000000-0000-0000-0000-000000000001'$$,
  $$values ('queued'::text, true)$$, 'attempts < 3 volta para queued sem agente');

select results_eq(
  $$select status, error from public.jobs where id = '00000000-0000-0000-0000-000000000002'$$,
  $$values ('failed'::text, 'Agente parou de responder'::text)$$, 'attempts = 3 vira failed');

-- Job queued com mais de 24 h vira failed.
reset role;
update public.jobs set created_at = now() - interval '25 hours' where id = '00000000-0000-0000-0000-000000000003';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
select public.requeue_stale_jobs();

select results_eq(
  $$select status, error from public.jobs where id = '00000000-0000-0000-0000-000000000003'$$,
  $$values ('failed'::text, 'Nenhum agente pegou o trabalho'::text)$$, 'queued antigo vira failed');

-- Outro usuário não enxerga os jobs.
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
select is((select count(*)::int from public.jobs), 0, 'RLS: outro usuário não vê jobs');

select * from finish();
rollback;
