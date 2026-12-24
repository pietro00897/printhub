-- App aberto para qualquer pessoa: cada conta pode ter impressoras com o mesmo id (ex.: a impressora de
-- exemplo que toda instalação nova recebe). O status ao vivo passa a ser único por dono + impressora.
-- Atenção: aplique junto com a atualização do agente, que agora faz o upsert com onConflict owner_id,printer_id.
alter table public.printer_status drop constraint printer_status_pkey;
alter table public.printer_status add primary key (owner_id, printer_id);
drop index if exists public.printer_status_owner;

-- Reportar problema / mandar ideia direto do app.
-- Quem usa o app só consegue inserir, e só em nome da própria conta. Ninguém lê pelo app: o
-- desenvolvedor lê no painel do Supabase. A Edge Function `feedback` grava e avisa pelo ntfy.
create table public.feedback (
  id          uuid        primary key default gen_random_uuid(),
  owner_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  kind        text        not null check (kind in ('problema', 'ideia', 'outro')),
  message     text        not null check (char_length(message) between 1 and 4000),
  app_version text        check (char_length(app_version) <= 40),
  platform    text        check (platform in ('windows', 'android', 'web')),
  screen      text        check (char_length(screen) <= 200),
  user_agent  text        check (char_length(user_agent) <= 300),
  -- últimos erros do app, já sem e-mails, tokens e chaves: [{ "at": "...", "text": "..." }], até 20
  errors      jsonb       not null default '[]'::jsonb
              check (jsonb_typeof(errors) = 'array' and jsonb_array_length(errors) <= 20),
  status      text        not null default 'novo' check (status in ('novo', 'visto', 'resolvido'))
);

create index feedback_created on public.feedback (created_at desc);
create index feedback_owner_created on public.feedback (owner_id, created_at desc);

alter table public.feedback enable row level security;

-- Só inserir, na própria conta, sempre como 'novo'. Sem policy de select, update ou delete:
-- uma pessoa não lê nem os próprios relatos, muito menos os de outra.
create policy "feedback: dono insere" on public.feedback
  for insert to authenticated
  with check (owner_id = auth.uid() and status = 'novo');

revoke all on public.feedback from anon;
