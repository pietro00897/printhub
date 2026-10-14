-- Fase 4: alertas da IA de monitoramento, estado da IA em printer_status e jobs 'notify'.
create table public.ai_alerts (
  id                uuid        primary key default gen_random_uuid(),
  owner_id          uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  printer_id        text        not null,
  created_at        timestamptz not null default now(),
  score             real        not null,
  -- arquivo em impressão quando o alerta abriu; vai no job de pausa do ntfy (o agente recusa se mudou)
  file_name         text,
  snapshot_path     text,
  status            text        not null default 'open'
                    check (status in ('open', 'ignored', 'paused', 'auto_paused', 'resolved')),
  resolved_at       timestamptz,
  resolved_by       text        check (resolved_by in ('app', 'ntfy', 'agent')),
  -- SHA-256 (hex) de um token aleatório de 32 bytes, usado só pelos botões do ntfy. Nulo depois de usado.
  action_token_hash text
);

create index ai_alerts_owner_printer_created on public.ai_alerts (owner_id, printer_id, created_at desc);

alter table public.ai_alerts enable row level security;

create policy "ai_alerts: dono lê" on public.ai_alerts
  for select to authenticated using (owner_id = auth.uid());
create policy "ai_alerts: dono insere" on public.ai_alerts
  for insert to authenticated with check (owner_id = auth.uid());
create policy "ai_alerts: dono atualiza" on public.ai_alerts
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "ai_alerts: dono apaga" on public.ai_alerts
  for delete to authenticated using (owner_id = auth.uid());

alter publication supabase_realtime add table public.ai_alerts;

alter table public.printer_status
  add column ai_state text not null default 'off'
    check (ai_state in ('off', 'warming', 'watching', 'alert', 'error')),
  add column ai_score real;

-- jobs.kind ganha 'notify' (usado pelo "Enviar teste" do ntfy).
alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check check (kind in ('slice', 'market', 'printer', 'notify'));
