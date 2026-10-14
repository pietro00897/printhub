-- Fase 3: hub de impressoras. Status ao vivo, histórico, jobs 'printer', bucket de snapshots e canal Realtime.

-- O agente publica as impressoras que enxerga (sem segredos): [{ printerId, driver, capabilities, cameraStreamUrl }].
alter table public.agents add column printers jsonb not null default '[]'::jsonb;

create table public.printer_status (
  printer_id     text             primary key,
  owner_id       uuid             not null default auth.uid() references auth.users (id) on delete cascade,
  agent_id       uuid             references public.agents (id) on delete set null,
  state          text             not null default 'offline'
                 check (state in ('offline', 'idle', 'printing', 'paused', 'finished', 'error')),
  progress       double precision not null default 0 check (progress >= 0 and progress <= 1),
  file_name      text,
  elapsed_s      int,
  remaining_s    int,
  nozzle         double precision,
  nozzle_target  double precision,
  bed            double precision,
  bed_target     double precision,
  light          boolean,
  message        text,
  snapshot_path  text,
  updated_at     timestamptz      not null default now()
);

create index printer_status_owner on public.printer_status (owner_id);

create table public.print_history (
  id          uuid        primary key default gen_random_uuid(),
  owner_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  printer_id  text        not null,
  file_name   text        not null,
  started_at  timestamptz not null,
  finished_at timestamptz not null default now(),
  result      text        not null check (result in ('completed', 'cancelled', 'error')),
  grams       jsonb,      -- [{ "tool": 0, "grams": 12.3 }] ou null quando desconhecido
  project_id  text,
  part_id     text,
  deducted    boolean     not null default false
);

create index print_history_owner_printer_finished on public.print_history (owner_id, printer_id, finished_at desc);

alter table public.printer_status enable row level security;
alter table public.print_history enable row level security;

create policy "printer_status: dono lê" on public.printer_status
  for select to authenticated using (owner_id = auth.uid());
create policy "printer_status: dono insere" on public.printer_status
  for insert to authenticated with check (owner_id = auth.uid());
create policy "printer_status: dono atualiza" on public.printer_status
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "printer_status: dono apaga" on public.printer_status
  for delete to authenticated using (owner_id = auth.uid());

create policy "print_history: dono lê" on public.print_history
  for select to authenticated using (owner_id = auth.uid());
create policy "print_history: dono insere" on public.print_history
  for insert to authenticated with check (owner_id = auth.uid());
create policy "print_history: dono atualiza" on public.print_history
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "print_history: dono apaga" on public.print_history
  for delete to authenticated using (owner_id = auth.uid());

alter publication supabase_realtime add table public.printer_status;
alter publication supabase_realtime add table public.print_history;

-- jobs.kind ganha 'printer' (o check inline da migration anterior tem o nome padrão jobs_kind_check).
alter table public.jobs drop constraint jobs_kind_check;
alter table public.jobs add constraint jobs_kind_check check (kind in ('slice', 'market', 'printer'));

-- Último snapshot de cada impressora: <uid>/<printerId>/latest.jpg (sobrescrito). Privado, 2 MB, só JPEG.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cams', 'cams', false, 2097152, array['image/jpeg'])
on conflict (id) do update
  set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];

create policy "cams: inserir na própria pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'cams' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "cams: ver a própria pasta" on storage.objects
  for select to authenticated
  using (bucket_id = 'cams' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "cams: atualizar a própria pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'cams' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "cams: apagar da própria pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'cams' and (storage.foldername(name))[1] = auth.uid()::text);

-- Realtime Authorization: broadcast em canais privados `printer:<uid>:<printerId>` (app envia `viewing`, agente envia fotos).
-- O uid do dono vai no tópico e a policy confere o prefixo: um usuário não escuta nem escreve nos canais de outro.
create policy "printer: ler broadcast dos canais de impressora" on realtime.messages
  for select to authenticated
  using (realtime.topic() like ('printer:' || auth.uid()::text || ':%') and realtime.messages.extension = 'broadcast');

create policy "printer: enviar broadcast nos canais de impressora" on realtime.messages
  for insert to authenticated
  with check (realtime.topic() like ('printer:' || auth.uid()::text || ':%') and realtime.messages.extension = 'broadcast');
