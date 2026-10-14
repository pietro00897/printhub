-- Fase 1c: agentes (um por casa), fila de jobs e bucket temporário de arquivos.
create table public.agents (
  id          uuid        primary key default gen_random_uuid(),
  owner_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  name        text        not null,
  location_id text,
  platform    text        not null,
  version     text        not null default '',
  capabilities text[]     not null default '{}',
  presets     jsonb       not null default '{}'::jsonb,
  paused      boolean     not null default false,
  last_seen   timestamptz,
  created_at  timestamptz not null default now()
);

create table public.jobs (
  id           uuid        primary key default gen_random_uuid(),
  owner_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind         text        not null check (kind in ('slice', 'market')),
  status       text        not null default 'queued'
               check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  requires     text        not null,
  payload      jsonb       not null default '{}'::jsonb,
  result       jsonb,
  error        text,
  agent_id     uuid        references public.agents (id) on delete set null,
  attempts     int         not null default 0,
  created_at   timestamptz not null default now(),
  claimed_at   timestamptz,
  heartbeat_at timestamptz,
  finished_at  timestamptz
);

create index jobs_owner_status_created on public.jobs (owner_id, status, created_at);

alter table public.agents enable row level security;
alter table public.jobs enable row level security;

create policy "agents: dono lê" on public.agents
  for select to authenticated using (owner_id = auth.uid());
create policy "agents: dono insere" on public.agents
  for insert to authenticated with check (owner_id = auth.uid());
create policy "agents: dono atualiza" on public.agents
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "agents: dono apaga" on public.agents
  for delete to authenticated using (owner_id = auth.uid());

create policy "jobs: dono lê" on public.jobs
  for select to authenticated using (owner_id = auth.uid());
create policy "jobs: dono insere" on public.jobs
  for insert to authenticated with check (owner_id = auth.uid());
create policy "jobs: dono atualiza" on public.jobs
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "jobs: dono apaga" on public.jobs
  for delete to authenticated using (owner_id = auth.uid());

alter publication supabase_realtime add table public.jobs;

-- Pega o job queued mais antigo que o agente sabe executar. Agente pausado no app não recebe nada.
-- security invoker: a RLS limita jobs e agentes ao dono.
create or replace function public.claim_job(p_agent uuid, p_caps text[])
returns setof public.jobs
language plpgsql
security invoker
as $$
begin
  return query
  update public.jobs
     set status = 'running',
         agent_id = p_agent,
         claimed_at = now(),
         heartbeat_at = now(),
         attempts = attempts + 1
   where id = (
           select j.id
             from public.jobs j
            where j.owner_id = auth.uid()
              and j.status = 'queued'
              and j.requires = any (p_caps)
              and not exists (select 1 from public.agents a where a.id = p_agent and a.paused)
            order by j.created_at
              for update skip locked
            limit 1
         )
  returning *;
end;
$$;

-- Manutenção da fila (os agentes chamam a cada minuto). Retorna o total de jobs afetados.
create or replace function public.requeue_stale_jobs()
returns int
language plpgsql
security invoker
as $$
declare
  n int := 0;
  c int;
begin
  -- Heartbeat vencido há mais de 3 min: volta para a fila ou falha após 3 tentativas.
  update public.jobs
     set status = 'queued', agent_id = null, claimed_at = null, heartbeat_at = null
   where owner_id = auth.uid()
     and status = 'running'
     and heartbeat_at < now() - interval '3 minutes'
     and attempts < 3;
  get diagnostics c = row_count;
  n := n + c;

  update public.jobs
     set status = 'failed', error = 'Agente parou de responder', finished_at = now()
   where owner_id = auth.uid()
     and status = 'running'
     and heartbeat_at < now() - interval '3 minutes'
     and attempts >= 3;
  get diagnostics c = row_count;
  n := n + c;

  -- Ninguém pegou em 24 h.
  update public.jobs
     set status = 'failed', error = 'Nenhum agente pegou o trabalho', finished_at = now()
   where owner_id = auth.uid()
     and status = 'queued'
     and created_at < now() - interval '24 hours';
  get diagnostics c = row_count;
  n := n + c;

  -- Limpeza: jobs com mais de 30 dias.
  delete from public.jobs
   where owner_id = auth.uid()
     and created_at < now() - interval '30 days';
  get diagnostics c = row_count;
  n := n + c;

  return n;
end;
$$;

revoke execute on function public.claim_job(uuid, text[]) from public, anon;
revoke execute on function public.requeue_stale_jobs() from public, anon;
grant execute on function public.claim_job(uuid, text[]) to authenticated;
grant execute on function public.requeue_stale_jobs() to authenticated;

-- Arquivos temporários dos jobs (STL/3MF de entrada, G-code de saída): privado, 50 MB, pasta do dono.
insert into storage.buckets (id, name, public, file_size_limit)
values ('job-files', 'job-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

create policy "job-files: inserir na própria pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'job-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "job-files: ver a própria pasta" on storage.objects
  for select to authenticated
  using (bucket_id = 'job-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "job-files: atualizar a própria pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'job-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "job-files: apagar da própria pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'job-files' and (storage.foldername(name))[1] = auth.uid()::text);
