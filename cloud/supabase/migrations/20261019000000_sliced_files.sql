-- Catálogo de fatiados: o agente copia o arquivo fatiado (Flash Studio, OrcaSlicer ou pasta qualquer)
-- assim que ele aparece e registra aqui o que o parser leu. Um registro por conteúdo (sha256) e dono.

create table public.sliced_files (
  id           uuid        primary key default gen_random_uuid(),
  owner_id     uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  agent_id     uuid        references public.agents (id) on delete set null,
  source       text        not null check (source in ('flash-studio', 'orcaslicer', 'folder')),
  file_name    text        not null,   -- nome original, ex.: 9004.3mf ou .1234.1.gcode
  project_name text,                   -- do log do fatiador; null quando não se sabe
  storage_path text        not null,   -- <uid>/<sha256><ext> no bucket sliced-files
  thumb_path   text,                   -- <uid>/<sha256>.png (miniatura do Flash Studio), opcional
  materials    jsonb       not null default '[]'::jsonb,  -- [{ tool, grams, type, colorHex }]
  hours        numeric,
  printer_model text,
  ifs_slots    jsonb,                  -- [{ toolId, slotId, materialName, color }]
  warnings     jsonb       not null default '[]'::jsonb,
  sha256       text        not null,
  size_bytes   bigint      not null,
  created_at   timestamptz not null default now(),
  unique (owner_id, sha256)
);

create index sliced_files_owner_created on public.sliced_files (owner_id, created_at desc);

alter table public.sliced_files enable row level security;

create policy "sliced_files: dono lê" on public.sliced_files
  for select to authenticated using (owner_id = auth.uid());
create policy "sliced_files: dono insere" on public.sliced_files
  for insert to authenticated with check (owner_id = auth.uid());
create policy "sliced_files: dono atualiza" on public.sliced_files
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "sliced_files: dono apaga" on public.sliced_files
  for delete to authenticated using (owner_id = auth.uid());

-- Arquivos: <uid>/<sha256><ext>. Privado, 50 MB, sem filtro de tipo (3MF, G-code e PNG chegam com tipos variados).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sliced-files', 'sliced-files', false, 52428800, null)
on conflict (id) do update
  set public = false, file_size_limit = 52428800, allowed_mime_types = null;

create policy "sliced-files: inserir na própria pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'sliced-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "sliced-files: ver a própria pasta" on storage.objects
  for select to authenticated
  using (bucket_id = 'sliced-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "sliced-files: atualizar a própria pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'sliced-files' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "sliced-files: apagar da própria pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'sliced-files' and (storage.foldername(name))[1] = auth.uid()::text);
