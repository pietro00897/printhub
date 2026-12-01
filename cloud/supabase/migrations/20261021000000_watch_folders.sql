-- FT5 PR 2: catálogo de fatiados com a origem "moonraker" (arquivos puxados da pasta de gcodes da impressora).
-- Esta migration também receberá as colunas de agents das pastas vigiadas (watch_folders*), no pacote seguinte.

alter table public.sliced_files drop constraint if exists sliced_files_source_check;
alter table public.sliced_files
  add constraint sliced_files_source_check check (source in ('flash-studio', 'orcaslicer', 'folder', 'moonraker'));
