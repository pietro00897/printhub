-- FT5 PR 2: catálogo de fatiados com a origem "moonraker" (arquivos puxados da pasta de gcodes da impressora).
-- Também traz as pastas vigiadas pela nuvem (FT-H): o app escreve `watch_folders` (desejado), o agente lê a cada 60 s
-- e publica o que aplicou em `watch_folders_active`.

alter table public.sliced_files drop constraint if exists sliced_files_source_check;
alter table public.sliced_files
  add constraint sliced_files_source_check check (source in ('flash-studio', 'orcaslicer', 'folder', 'moonraker'));

-- null = "padrão do agente" (agent.json ou padrão da plataforma). Formato: [{ path, source, recursive }], até 20 itens.
alter table public.agents add column if not exists watch_folders jsonb;
alter table public.agents drop constraint if exists agents_watch_folders_check;
alter table public.agents
  add constraint agents_watch_folders_check
  check (watch_folders is null or (jsonb_typeof(watch_folders) = 'array' and jsonb_array_length(watch_folders) <= 20));

-- Publicado pelo agente: [{ path, resolvedPath, source, recursive, extensions, status, message? }].
alter table public.agents add column if not exists watch_folders_active jsonb not null default '[]'::jsonb;
alter table public.agents add column if not exists watch_folders_applied_at timestamptz;

-- Escrito pelo app junto com `watch_folders` (inclusive ao restaurar o padrão, com null): pendente = updated_at > applied_at.
alter table public.agents add column if not exists watch_folders_updated_at timestamptz;
