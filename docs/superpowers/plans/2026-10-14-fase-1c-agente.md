# Fase 1c — Agente, fila de jobs, fatiamento e Amazon: Plano de Implementação

> **Para agentes:** execute uma tarefa por vez, em ordem, com TDD (teste falhando → código → teste passando → commit).
> **Regra do Pedro:** todo subagente despachado usa `model: "sonnet"`.

**Goal:** Agente local (Windows na bandeja e Raspberry Pi headless) que consome uma fila de jobs no Supabase para fatiar STL/3MF
(OrcaSlicer ou Orca-Flashforge por impressora) e raspar a Amazon BR/Shopee. O app cria os jobs e mostra o resultado ao vivo.

**Spec:** `docs/superpowers/specs/2026-10-14-fase-1c-agente.md` (leia antes de qualquer tarefa).

## Restrições globais

- As mesmas das fases anteriores para o **app** (`docs/superpowers/plans/2026-10-14-fase-1b-projetos.md`, "Restrições globais").
- **Agente** (`agent/`): Node 22, TypeScript estrito, ESM, Vitest. Mesmo estilo (sem ponto e vírgula, aspas simples). Logs e mensagens ao usuário em pt-BR.
  Antes de cada commit que toque `agent/`, rode em `agent/`: `npm test`, `npx tsc --noEmit` e `npx oxlint` (zero warnings).
- **Toda E/S do agente fica atrás de interfaces injetáveis** (fs, spawn, relógio, cliente Supabase, navegador), para os testes rodarem sem Orca, sem rede e sem navegador.
- **Nada de segredo no repositório.** O `agent.json` de exemplo usa placeholders.
- **Nuvem:** migration nova em `cloud/supabase/migrations/`. Nunca edite migrations antigas.
- Mensagens de commit convencionais (`feat(agent): …`, `feat(cloud): …`, `feat(app): …`), com as linhas de atribuição passadas pelo orquestrador.

## Estrutura nova

```
cloud/supabase/migrations/20261015000000_agents_jobs.sql
cloud/supabase/tests/agents_jobs_test.sql          (pgTAP)
agent/
  package.json, tsconfig.json, vitest.config.ts, build.mjs (esbuild), agent.example.json
  src/
    config.ts         (carregar/validar agent.json)
    log.ts            (arquivo diário + console, rotação 7 dias)
    session.ts        (storage da sessão: DPAPI no Windows, chmod 600 no Linux)
    cloud.ts          (cliente Supabase + funções de alto nível: claim, heartbeat, finish, fail, upload/download, presence)
    slicer/command.ts, slicer/profiles.ts, slicer/run.ts, slicer/detect.ts
    market/amazon.ts, market/shopee.ts, market/browser.ts, market/cache.ts, market/stats.ts (cópia de cloud/_shared/market/stats.ts)
    jobs/loop.ts, jobs/slice.ts, jobs/market.ts
    tray/tray.ts, tray/loginServer.ts, startup.ts
    main.ts           (CLI: [--headless] [--login] [--config caminho])
  scripts/package-win.mjs, scripts/install-pi.sh, scripts/printhub-agent.service
app/src/
  domain/types.ts     (+ Agent, Job, JobStatus, PrinterProfile.slicer/defaultPresets, MarketSource 'amazon')
  agents/agentsClient.ts, agents/useAgents.ts, agents/jobsClient.ts, agents/useJob.ts
  settings/AgentsSection.tsx
  slice/SlicePanel.tsx
  market/ (MarketPanel ganha Amazon/Shopee via agente)
```

---

### Task 1: Migration — agents, jobs, claim e bucket

**Files:** Create `cloud/supabase/migrations/20261015000000_agents_jobs.sql` and `cloud/supabase/tests/agents_jobs_test.sql`.

- Tabelas `agents` e `jobs` exatamente como na spec, seção 4.1, com `owner_id uuid not null default auth.uid() references auth.users`.
  Cheques: `jobs.status in (...)` e `jobs.kind in ('slice','market')`. Índices: `jobs (owner_id, status, created_at)`.
- RLS habilitado. Políticas "dono faz tudo" (`owner_id = auth.uid()`) em select/insert/update/delete nas duas tabelas.
- `alter publication supabase_realtime add table public.jobs;`
- `claim_job(p_agent uuid, p_caps text[]) returns setof jobs`, `language plpgsql security invoker`:
  ```sql
  update jobs set status='running', agent_id=p_agent, claimed_at=now(), heartbeat_at=now(), attempts=attempts+1
  where id = (select id from jobs where owner_id = auth.uid() and status='queued' and requires = any(p_caps)
              order by created_at for update skip locked limit 1)
  returning *;
  ```
- `requeue_stale_jobs() returns int`: um job running com o heartbeat vencido há mais de 3 min volta para `queued`, com `agent_id = null`, se `attempts < 3`, ou vira `failed` com o erro 'Agente parou de responder'.
  Um job queued com mais de 24 h vira `failed` com 'Nenhum agente pegou o trabalho'. Jobs com `created_at` de mais de 30 dias são apagados. Tudo só do `auth.uid()`. Retorna o total afetado.
- `grant execute` nas duas funções para `authenticated`.
- O bucket `job-files` é privado, com `file_size_limit` de 50 MB, e as políticas de insert/select/update/delete limitadas à pasta `auth.uid()` (siga o padrão do `quote-pdfs` na migration de 2026-10-13).
- pgTAP: `claim_job` devolve o mais antigo; um segundo claim devolve o próximo; `requires` fora de `p_caps` não é pego; requeue com attempts < 3 e = 3; o job queued antigo vira failed.
  Use `set local role authenticated` + `set local request.jwt.claims` para simular o usuário (padrão documentado do Supabase).
- Validação local: sem Postgres disponível, confira a sintaxe com `npx -y pgsql-parser` ou similar. Se nada funcionar, revise com cuidado e diga no relatório que não rodou.

**Commit:** `feat(cloud): agents and jobs queue with claim and job-files bucket`

---

### Task 2: Esqueleto do agente, configuração e logs

**Files:** Create `agent/package.json` (`"type": "module"`, scripts `test`, `build`, `lint`), `tsconfig.json`, `vitest.config.ts`, `agent.example.json`, `src/config.ts`, `src/log.ts` (+ testes). Modify `.github/workflows/ci.yml` (job `agent`: `npm ci`, `npm run lint`, `npm test`, `npx tsc --noEmit`, `npm run build`).

- Deps: `@supabase/supabase-js`, `playwright-core`, `systray2`. Dev: `typescript`, `vitest`, `oxlint`, `esbuild`, `@types/node`.
- `loadConfig(path, fs?)`: lê o JSON, valida os campos obrigatórios (`name`, `supabaseUrl`, `supabaseAnonKey`) e os tipos, aplica os padrões
  (`market.browser` = `msedge` no win32 e `chromium` no linux; `market.amazon`/`shopee` = true). Erro com mensagem pt-BR dizendo qual campo está errado.
- `createLogger(dir, now?)`: `info/warn/error` gravam no arquivo `agent-AAAA-MM-DD.log` e no console. `pruneLogs` apaga os arquivos com mais de 7 dias. Testes com um diretório temporário.
- `build.mjs`: o esbuild empacota `src/main.ts` em `dist/agent.mjs` (platform node, format esm, target node22). Deixa `systray2` e `playwright-core` como `external`, já que vão em `node_modules` do zip.
  Tem que conseguir importar `../app/src/parser/parseSlicedFile.ts`: confira se ele compila sem DOM. Ajuste o `tsconfig` do agente para incluir esse arquivo e as dependências dele (`fflate` vira dependência do agente).
- `src/main.ts` mínimo: só faz parse dos args e carrega a config. O loop vem depois.

**Commit:** `feat(agent): scaffold with config, logs and CI`

---

### Task 3: Sessão e cliente da nuvem

**Files:** Create `agent/src/session.ts`, `agent/src/cloud.ts` (+ testes).

- `session.ts`:
  - `createSessionStorage(path, platform, protector?)`: um storage compatível com o `auth.storage` do supabase-js (getItem/setItem/removeItem). Ele grava num arquivo JSON.
  - No `win32`, o conteúdo passa por um `protector` (`protect(text) → base64` e `unprotect`). A implementação padrão chama PowerShell
    (`[Security.Cryptography.ProtectedData]::Protect(..., 'CurrentUser')`) via `execFile`.
  - No Linux, grava com `mode 0o600`.
  - Nos testes, o protector é falso.
- `cloud.ts`: `createCloud(config, storage, deps?)` devolve:
  `login(email, password)`, `isLoggedIn()`, `upsertAgent(info)` (com o id persistido num `agent-id` ao lado da sessão), `presence()` (last_seen),
  `claim(caps)`, `heartbeat(jobId)` (devolve o status atual, para detectar `cancelled`), `finish(jobId, result)`, `fail(jobId, error)`,
  `requeueStale()`, `download(path) → Buffer`, `upload(path, data, contentType)`, `removeFiles(paths)`, `listOldOutputs(days)`,
  e `onJobInserted(cb)` (Realtime) com um `unsubscribe`.
  Testes com um cliente supabase-js **falso**, conferindo as chamadas (tabela, filtros, rpc) e o tratamento de erro.

**Commit:** `feat(agent): session storage and cloud client`

---

### Task 4: Fatiadores

**Files:** Create `agent/src/slicer/command.ts`, `profiles.ts`, `detect.ts`, `run.ts`, `agent/src/jobs/slice.ts` (+ testes).

- `slicerCommand(kind: 'orca' | 'orca-flashforge', a: { exe, input, machine, process, filaments: string[], outDir, outName })` → `{ file, args }`, com os args da spec (5.3).
  Os dois fatiadores usam a mesma sintaxe de CLI (o Orca-Flashforge é um fork), mas a função continua separada por `kind` para divergências futuras.
- `scanProfiles(dir, fs?)` → `{ machine: Preset[], process: Preset[], filament: Preset[] }` com `Preset = { name, file }`.
  O nome sai do campo `"name"` do JSON; sem ele, do nome do arquivo sem extensão. Arquivo inválido é ignorado, com um aviso no log.
- `detectCapabilities(config, deps)`: um fatiador entra se o exe existe e `execFile(exe, ['--help'])` termina em até 20 s; a Amazon/Shopee entra se `browser.check()` passa. Também devolve os `presets` por fatiador.
- `runSlicer(cmd, { timeoutMs, signal, spawn })` → `{ code, log: string[] }`. Guarda as últimas 50 linhas de stdout/stderr, mata no timeout ou no abort (no Windows, com `taskkill /T /F /PID`).
- `jobs/slice.ts`: `handleSlice(job, deps)`. Baixa a entrada para um tmp, resolve os presets pelo nome (erro "Perfil X não encontrado neste agente"), roda,
  procura a saída (`*.gcode.3mf` ou `*.gcode`), faz o parse com `parseSlicedFile(new File([buf], name))`, sobe a saída para `<uid>/<jobId>/<outName>`,
  apaga a entrada da nuvem e o tmp local, e devolve `{ parsed, outputPath, outputName, log }`. Erros viram `Error` com a mensagem pt-BR + o log.
- Testes: os args exatos; o scan com fs falso; o detect com execFile falso; o run com spawn falso (sucesso, código ≠ 0, timeout, abort); e o `handleSlice` ponta a ponta com tudo falso
  (use um 3MF fatiado mínimo das fixtures/testes do parser do app como "saída").

**Commit:** `feat(agent): slicer integration for OrcaSlicer and Orca-Flashforge`

---

### Task 5: Pesquisa de mercado no agente

**Files:** Create `agent/src/market/stats.ts` (cópia fiel de `cloud/supabase/functions/_shared/market/stats.ts`, com um comentário apontando a origem), `amazon.ts`, `shopee.ts`, `browser.ts`, `cache.ts`, `agent/src/jobs/market.ts`, fixtures HTML (+ testes).

- `parseAmazonSearch(html)` → `{ blocked: boolean; listings: Listing[] }`. Lê os cards `[data-component-type="s-search-result"]`, o título (`h2`), o preço (`.a-price .a-offscreen`, formato "R$ 1.234,56"),
  o link (absoluto em `https://www.amazon.com.br`) e a imagem (`img.s-image`). Ignora cards sem preço. `blocked` = existe o form de captcha (`/errors/validateCaptcha`), o texto "digite os caracteres" ou nenhum card na página.
  Usa um parser HTML leve (`node-html-parser`) para não depender de DOM.
- `parseShopeeSearch(html)`: o melhor esforço sobre o HTML renderizado. Sem itens → `blocked`.
- Fixtures: crie HTMLs **sintéticos e pequenos** que reproduzem a estrutura (não baixe páginas reais): `amazon-ok.html`, `amazon-captcha.html`, `shopee-ok.html`, `shopee-empty.html`.
- `browser.ts`: `createBrowser(config)` → `{ check(), fetchHtml(url, { waitFor? }) }` com `playwright-core` (`chromium.launch({ channel: 'msedge' })` no Windows, `executablePath` no Linux), headless, locale pt-BR, um contexto por busca, timeout de 30 s.
- `cache.ts`: um cache em arquivo JSON por `(source, normalize(keywords))` com TTL de 24 h, e um `rateLimiter(minIntervalMs = 20_000, clock)`.
- `jobs/market.ts`: `handleMarket(job, deps)` → `MarketSourceResult` (o tipo do app; copie a interface para `agent/src/types.ts`), com o `summary` via stats e `fallbackUrl` (busca da Amazon `https://www.amazon.com.br/s?k=...`; Shopee igual à edge function).
- Testes: o parse de cada fixture, o cache (hit, expirado), o rate limiter com um relógio falso e o `handleMarket` com o browser falso (ok, bloqueado, erro → `status: 'error'`).

**Commit:** `feat(agent): Amazon and Shopee scraping with cache and rate limit`

---

### Task 6: Loop de jobs

**Files:** Create `agent/src/jobs/loop.ts` (+ testes). Modify `agent/src/main.ts`.

- `createJobLoop(deps: { cloud, handlers: { slice, market }, caps, log, clock, pollMs = 30_000, heartbeatMs = 30_000 })` → `{ start(), stop(), pause(), resume(), state }`.
  - `state`: `'idle' | 'working' | 'paused' | 'offline'` + o job atual (nome do arquivo ou palavras-chave). Emite `onState(cb)` para a bandeja.
  - Ciclo: se não está pausado nem ocupado → `claim(caps)` → roda o handler com um `AbortController`. O heartbeat em intervalo chama `cloud.heartbeat`; se ele voltar `cancelled`, aborta o handler. Sucesso → `finish`; erro → `fail`.
  - Gatilhos: o Realtime (`onJobInserted`) e o polling. A `presence()` e o `requeueStale()` rodam a cada 30 s/60 s. A limpeza de saídas com mais de 7 dias, 1× por dia.
  - Erro de rede: estado `offline`, com backoff exponencial até 5 min; volta sozinho.
- `main.ts`: carrega a config e o logger, cria a sessão e a cloud. Se não houver login: com `--login`, faz o prompt no terminal (lê a senha sem eco); sem `--login`, faz o login pela bandeja (Task 7).
  Depois detecta as capabilities, faz `upsertAgent` (nome, local, plataforma, versão, caps, presets) e inicia o loop. `--headless` não carrega a bandeja.
- Testes com relógio falso (fake timers): claim → finish; erro → fail; cancel no heartbeat → abort + fail ('Cancelado'); pausado → sem claim; offline → backoff → recuperação; um job por vez.

**Commit:** `feat(agent): job loop with heartbeat, cancel and presence`

---

### Task 7: Bandeja, login local, inicialização e empacotamento

**Files:** Create `agent/src/tray/tray.ts`, `tray/loginServer.ts`, `src/startup.ts`, `scripts/package-win.mjs`, `scripts/install-pi.sh`, `scripts/printhub-agent.service`, `agent/README.md` (+ testes do que for puro). Modify `.github/workflows/release.yml` (job `agent`: build + os dois artefatos `printhub-agent-windows.zip` e `printhub-agent-pi.tar.gz`).

- `tray.ts` (systray2): o ícone (gere um `.ico`/`.png` simples na build, ou embuta em base64), o tooltip por estado, e o menu da spec (5.4).
  As ações chamam `loop.pause/resume`, abrem a pasta (`explorer`) e a config (`notepad`), "Entrar novamente" abre o login, "Iniciar com o Windows" usa o `startup.ts`, e Sair para o loop e encerra.
  Deixe a lógica de montar o menu a partir do estado numa função pura e testada (`buildMenu(state, startupEnabled)`).
- `loginServer.ts`: um servidor HTTP em `127.0.0.1` (porta aleatória) com uma página simples pt-BR (e-mail + senha), um token anti-CSRF na URL, e o POST → `cloud.login`.
  Abre no navegador padrão (`start`) e fecha depois do sucesso. Testes do handler (sem rede real).
- `startup.ts`: liga/desliga um atalho `.cmd` em `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup` (escreva um `.cmd` que chama o `node.exe` + `agent.mjs` com `start /min`, sem precisar de `.lnk`). Testes com fs falso.
- `package-win.mjs`: monta `dist/printhub-agent-windows/` com o `node.exe` (baixado de nodejs.org, versão fixa 22.x, só no CI), o `agent.mjs`, `node_modules` de produção (systray2, playwright-core e o que o bundle externalizar), `agent.example.json` e `PrintHub Agente.cmd`. Depois zipa.
- `install-pi.sh`: verifica a arquitetura arm64, instala o Node 22 (NodeSource) e o `chromium`, copia para `/opt/printhub-agent`, cria `/etc/printhub-agent.json` a partir do exemplo (se não existir), instala e habilita a unidade systemd com `--headless`, e lembra de rodar `--login` uma vez.
- `README.md`: a instalação no Windows e no Pi, a exportação dos perfis do Orca/Orca-Flashforge para as pastas, e onde ficam os logs.

**Commit:** `feat(agent): tray app, local login, startup and packaging`

---

### Task 8: App — tipos, clientes de agentes/jobs e tela de Agentes

**Files:** Modify `app/src/domain/types.ts`, `app/src/settings/SettingsScreen.tsx` e `PrinterRow` (fatiador + perfis padrão). Create `app/src/agents/agentsClient.ts`, `useAgents.ts`, `jobsClient.ts`, `useJob.ts`, `app/src/settings/AgentsSection.tsx` (+ testes).

- Tipos: `Agent` (espelho da tabela, camelCase), `JobStatus`, `Job`, `SlicePayload`, `SliceResult` (`{ parsed: ParsedSlice; outputPath; outputName; log: string[] }`), `MarketSource` += `'amazon'`.
  Em `PrinterProfile`, acrescente `slicer?: 'orca' | 'orca-flashforge'` e `slicePresets?: { machine?: string; process?: string; filament?: string }`.
  O seed fica com a AD5X em `orca-flashforge` e a Neptune em `orca`. Registros antigos sem o campo usam o padrão pelo nome (`/ad5x|flashforge/i` → orca-flashforge, senão orca).
- `agentsClient` (supabase direto, **não** passa pelo sync de `records`): `listAgents()`, `setPaused(id, bool)`, `removeAgent(id)`, `isOnline(agent, now)` (< 90 s) e `hasCapability(agents, cap, now, withinMs = 24h)`.
- `jobsClient`: `createSliceJob(file, payload)` (upload `<uid>/<jobId>/<nome>` + insert; arquivo > 50 MB → erro pt-BR), `createMarketJob(source, keywords)`, `cancelJob(id)`, `getJob(id)`,
  `watchJob(id, cb)` (Realtime em `jobs` filtrado por id + polling de 5 s de reserva) e `downloadUrl(path)` (signed URL de 10 min).
- `useAgents()` (polling de 15 s) e `useJob(id)`.
- `AgentsSection` em Config: a lista da spec (seção 6), com Pausar/Retomar e Remover (com confirmação). Sem agentes: "Nenhum agente instalado. Veja agent/README.md."
- `PrinterRow`: o select "Fatiador" e três selects de perfis padrão. As opções vêm da união dos `presets` dos agentes para aquele fatiador; o texto livre é aceito se a lista estiver vazia.
- Testes com o cliente supabase mockado (`vi.mock('../cloud/supabase')`).

**Commit:** `feat(app): agents and jobs clients with agents settings`

---

### Task 9: App — "Fatiar no agente"

**Files:** Create `app/src/slice/SlicePanel.tsx` (+ teste). Modify `app/src/quote/QuickQuoteEditor.tsx` e `app/src/project/PartForm.tsx` (e o fluxo de anexo da 1b, se for o ponto natural para "anexar G-code").

- O seletor de arquivo do orçamento e da peça aceita também `.stl` e o `.3mf` sem fatiamento. Um `.stl`, ou um `.3mf` cujo parse devolve o aviso `not-sliced`, abre o `SlicePanel` em vez de aplicar o parse.
- O `SlicePanel({ file, printer, agents, onResult })` traz o fatiador (da impressora), os selects de perfil (padrões da impressora; opções dos presets dos agentes online com esse fatiador) e o botão **Fatiar**,
  desabilitado sem agente capaz ("Nenhum agente com Orca-Flashforge visto nas últimas 24 h") ou offline ("Fatiar precisa de internet").
  Os estados vêm de `useJob`: "Enviando…", "Na fila (aguardando agente)", "Fatiando no {agente}… mm:ss", "Pronto", ou "Falhou: msg [Ver log] [Tentar de novo]" e o botão "Cancelar" enquanto queued/running.
  Pronto → `onResult(result)`. O editor aplica `result.parsed` com o mesmo caminho do parse de arquivo (`applyParsedSlice` / `partFromParsed`) e mostra o link "Baixar G-code" (`downloadUrl`).
  Na peça do projeto, também mostra o botão "Anexar G-code ao projeto": baixa o arquivo pela signed URL e passa pelo fluxo de anexo da 1b.
- Testes com `jobsClient` e `useAgents` mockados: sem agente, fila, rodando, pronto (aplica horas e gramas), falhou + tentar de novo, e cancelar.

**Commit:** `feat(app): slice STL files through the agent`

---

### Task 10: App — Amazon e Shopee via agente no Mercado

**Files:** Modify `app/src/market/marketClient.ts`, `app/src/quote/MarketPanel.tsx`, `app/src/quote/QuickQuoteScreen.tsx` (onde o search é ligado) (+ testes).

- Comparar: chama a edge function, como hoje. Em paralelo, se existe um agente online com `market:amazon`, cria o job `market/amazon`.
  Se a Shopee voltou `blocked` e existe um agente com `market:shopee`, cria o job `market/shopee`.
- O `MarketPanel` mostra 3 fontes (ML, Shopee e Amazon), cada uma com o seu estado: "Buscando no agente {nome}…", o resultado, bloqueado com o link, ou sem agente (Amazon: só "Ver na Amazon" com `fallbackUrl`).
  Quando os jobs chegam, o resultado salvo em `MarketSearch` é atualizado com `repo.marketSearches.update` (a fonte substituída ou acrescentada).
- O indicador "seu preço vs. mediana" passa a considerar todas as fontes com `ok`.
- Testes com o edge function e o `jobsClient` mockados: agente online (a Amazon chega depois), sem agente (só o link), e a Shopee bloqueada substituída pelo job.

**Commit:** `feat(app): Amazon and Shopee results through the agent`

---

### Task 11: Documentação e verificação final

- `docs/setup.md`: a seção "Agente (Fase 1c)", com o `supabase db push` da migration nova, a instalação no PC/notebook e no Pi (aponte para `agent/README.md`), a exportação dos perfis e o primeiro login.
- `docs/release-checklist.md`: a seção "Fase 1c" com os itens do critério de pronto (spec, seção 10).
- `docs/superpowers/specs/2026-10-13-printhub-design.md`: no Roadmap, marque a 1c como entregue, apontando para a spec da 1c.
- Rode tudo: `app/` (vitest, tsc, oxlint, build), `agent/` (test, tsc, oxlint, build) e `deno test` da nuvem.

**Commit:** `docs: phase 1c setup, release checklist and roadmap`
