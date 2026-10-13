-- Documentos sincronizados do app (um registro por entidade).
create table public.records (
  owner_id   uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text        not null,
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null,
  deleted    boolean     not null default false,
  synced_at  timestamptz not null default clock_timestamp(),
  primary key (owner_id, kind, id)
);

create index records_owner_synced on public.records (owner_id, synced_at);

alter table public.records enable row level security;

create policy "dono lê e escreve os próprios registros" on public.records
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Upsert em lote: só substitui quando o updated_at recebido é mais novo (vence o mais recente).
create or replace function public.push_records(items jsonb)
returns void
language sql
security invoker
as $$
  insert into public.records (owner_id, kind, id, data, updated_at, deleted, synced_at)
  select auth.uid(),
         i ->> 'kind',
         i ->> 'id',
         i -> 'data',
         (i ->> 'updated_at')::timestamptz,
         coalesce((i ->> 'deleted')::boolean, false),
         clock_timestamp()
  from jsonb_array_elements(items) as i
  on conflict (owner_id, kind, id) do update
    set data = excluded.data,
        updated_at = excluded.updated_at,
        deleted = excluded.deleted,
        synced_at = clock_timestamp()
    where public.records.updated_at < excluded.updated_at;
$$;

revoke execute on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;

-- PDFs de orçamento: leitura pública pela URL, escrita só na pasta do próprio usuário.
insert into storage.buckets (id, name, public, allowed_mime_types) values ('quote-pdfs', 'quote-pdfs', true, array['application/pdf'])
on conflict (id) do nothing;

create policy "pdf: inserir na própria pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'quote-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "pdf: ver a própria pasta" on storage.objects
  for select to authenticated
  using (bucket_id = 'quote-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "pdf: atualizar a própria pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'quote-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
