# Fase 3 — Hub de impressoras e câmeras: Plano de Implementação

> **Para agentes:** execute uma tarefa por vez, em ordem, com TDD (teste falhando → código → teste passando → commit).
> **Regra do Pedro:** todo subagente despachado usa `model: "sonnet"`.

**Goal:** Drivers Moonraker e Flashforge no agente, com monitor de status, snapshots, lane de comandos e histórico. No app, a tela Impressoras com status ao vivo, câmera (LAN ou fotos via broadcast) e controles,
mais "Imprimir em…" e a baixa de filamento ao terminar.

**Spec:** `docs/superpowers/specs/2026-10-14-fase-3-hub-impressoras.md` (leia antes de qualquer tarefa).

## Restrições globais
- As mesmas da Fase 1c (`docs/superpowers/plans/2026-10-14-fase-1c-agente.md`, "Restrições globais") para `agent/`, `app/` e `cloud/`.
- **Toda E/S dos drivers fica atrás de um `fetch` injetável** (e de um `net.Socket` injetável, se usar TCP 8899). Os testes usam servidores HTTP falsos locais (`http.createServer` em porta 0) ou fetch falso.
- Nunca grave `checkCode`/`apiKey` em log, em payload de job, em `agents.printers` ou em `printer_status`.
- Limites validados **no agente** (spec, seção 5), além do app.

## Estrutura nova
```
cloud/supabase/migrations/20261016000000_printers.sql
cloud/supabase/tests/printers_test.sql
agent/src/printers/
  driver.ts, types.ts (PrinterStatus, PrintOptions, Capability), limits.ts
  moonraker.ts, flashforge.ts (+ __fixtures__/ com JSONs de resposta)
  monitor.ts, snapshots.ts, commands.ts, history.ts
app/src/printers/
  printersClient.ts, usePrinterStatus.ts, usePrintHistory.ts, useLiveSnapshots.ts
  PrintersScreen.tsx, PrinterDetail.tsx, CameraView.tsx, PrinterControls.tsx, PrintToDialog.tsx, FinishedPrintsBanner.tsx
```

---

### Task 1: Migration — printer_status, print_history, jobs 'printer' e bucket cams
**Files:** Create `cloud/supabase/migrations/20261016000000_printers.sql` and `cloud/supabase/tests/printers_test.sql`.
- As tabelas como na spec (3.3), com `owner_id default auth.uid()`, RLS por dono (select/insert/update/delete) e as duas na publicação `supabase_realtime`.
- Troque o check de `jobs.kind` para incluir `'printer'` (drop constraint pelo nome + add).
- O bucket privado `cams` tem limite de 2 MB e só aceita `image/jpeg`, com políticas da pasta `auth.uid()` (o padrão das migrations anteriores).
- Realtime **broadcast** em canais privados: crie a política em `realtime.messages` permitindo select/insert para `authenticated` quando `realtime.topic()` começa com `'printer:'`
  (o padrão documentado de "Realtime Authorization"). O canal é por impressora e o usuário é único, então o tópico basta.
- pgTAP: as RLS das duas tabelas (outro usuário não vê), o check de `kind` aceitando 'printer', e um insert/consulta de `print_history`.
- Valide a sintaxe com `libpg-query` (npm), como na 1c. Não há Postgres local.
**Commit:** `feat(cloud): printer status, print history, printer jobs and cams bucket`

### Task 2: Tipos, limites e driver Moonraker
**Files:** Create `agent/src/printers/types.ts`, `driver.ts`, `limits.ts`, `moonraker.ts`, fixtures e testes. Modify `agent/src/config.ts` (o bloco `printers` validado: driver ∈ {moonraker, flashforge}, `host` obrigatório, `serialNumber`+`checkCode` obrigatórios no flashforge) e `agent.example.json`.
- `PrinterStatus` = `{ state, progress, fileName, elapsedS, remainingS, nozzle, nozzleTarget, bed, bedTarget, light: boolean | null, message }` (mesmo vocabulário da tabela).
- `limits.ts`: `validateTemp(target, c)` (bico 0–300, mesa 0–120), `validateJog(axis, mm)` (|mm| ≤ 50, eixo válido) e `assertIdleForMotion(state)`, com erros em pt-BR.
- `createMoonrakerDriver({ host, apiKey?, camera?, fetch })` implementa a interface (spec 3.1).
  - Mapa de estado: `print_stats.state` → standby=idle, printing, paused, complete=finished, cancelled=idle, error. O `webhooks.state != ready` vira error.
  - O progresso vem de `virtual_sdcard.progress`. O restante é estimado: `print_duration/progress − print_duration`.
  - A luz é configurável: `lightGcode` on/off na config (padrão: `SET_LED LED=chamber_light WHITE=1` / `WHITE=0`). Sem config, a capability `light` fica off.
  - O snapshot vem de `/server/webcams/list` (a primeira webcam com `snapshot_url`; uma URL relativa é resolvida contra `http://host`) ou de `camera.snapshotUrl`.
  - Metadata do arquivo: `GET /server/files/metadata?filename=` → `filament_weight_total` e, se existir, `filament_weights`.
- Testes com um servidor HTTP falso cobrindo cada caso (status idle, printing com 42%, paused, error), os comandos (URL e corpo), o upload multipart (o campo `print=true`) e o snapshot.
**Commit:** `feat(agent): printer driver interface and Moonraker driver`

### Task 3: Driver Flashforge (AD5X)
**Files:** Create `agent/src/printers/flashforge.ts`, fixtures e testes.
- Baixe a referência `https://raw.githubusercontent.com/Parallel-7/flashforge-api-docs/main/endpoints/endpoints_ad5x_1.2.1.yaml` para `agent/src/printers/__fixtures__/` (só para os testes e a consulta; cite a origem num comentário).
  Implemente exatamente o que ela define para `/detail`, `/control` (`jobCtl_cmd` e os cmds de luz, temperatura e movimento que existirem) e `/uploadGcode` (headers, incluindo `useMatlStation`, `gcodeToolCnt` e `materialMappings`).
- Todos os requests levam `serialNumber` e `checkCode`. Uma resposta com `code != 0` vira erro com a `message`. Timeout de 10 s.
- Se o YAML não tiver cmd HTTP para jog/home/temperatura, use o TCP 8899 com G-code via `~` (se a referência TCP do mesmo repo documentar). Senão, deixe a capability correspondente off e documente.
- O `materialMappings` vem de `PrintOptions.ifs.toolSlots` (ferramenta i → slot), no formato exigido pela spec (provavelmente base64 de JSON; siga o YAML).
- O snapshot é tirado de `cameraStreamUrl` (MJPEG): abra o stream, leia o primeiro frame JPEG (do `0xFFD8` ao `0xFFD9`) e feche. Timeout de 5 s.
- Testes com um servidor HTTP falso: `/detail` mapeado para `PrinterStatus`, pause/continue/cancel com o `jobID` da impressão atual, o upload com os headers e o checkCode, um erro `code != 0`, e o snapshot extraindo um frame de um MJPEG sintético.
**Commit:** `feat(agent): Flashforge AD5X driver`

### Task 4: Monitor, snapshots, histórico e lane de comandos no agente
**Files:** Create `agent/src/printers/monitor.ts`, `snapshots.ts`, `history.ts`, `commands.ts` (+ testes). Modify `agent/src/cloud.ts` (upsertPrinterStatus, insertHistory, uploadSnapshot, `broadcast(channel, event, payload)`, `onBroadcast(channel, event, cb)` e `claim` com uma lista de caps arbitrária) e `agent/src/main.ts` (cria os drivers da config, publica em `agents.printers` e inicia o monitor e a lane).
- `monitor`: um loop por impressora com o intervalo de 5 s (2 s com espectadores). Faz upsert quando há mudança relevante ou a cada 60 s. Marca offline após 3 falhas. Detecta as transições → `history.record(...)`.
  Guarda em memória o último arquivo iniciado pelo app (`projectId`/`partId`/gramas) para preencher o histórico.
- `snapshots`: assina `onBroadcast('printer:<id>', 'viewing')` e mantém `viewersUntil = now + 30 s`. Enquanto ativo, a cada 2 s faz `driver.snapshot()` → redimensiona (`sharp`, opcional: se o import falhar, envia o original se ≤ 200 KB, senão pula) → `broadcast('printer:<id>', 'frame', { jpegBase64, at })`.
  Imprimindo: um snapshot a cada 60 s no bucket `cams` + `snapshot_path` no status.
- `commands`: o segundo loop de claim com `printer:<id>` para cada impressora configurada. Antes de executar, valida (limits) e a idade (job com mais de 2 min queued → fail "Comando expirou").
  Executa a ação → `finish({ status })` ou `fail(msg)`. O `print` baixa do `job-files`, chama `driver.upload` e apaga a entrada da nuvem.
- Testes com fake timers e drivers/cloud falsos: o upsert só na mudança, as transições → history, offline, os espectadores → frames a cada 2 s parando 30 s depois, os comandos (sucesso, limite inválido, expirado, impressora ocupada no print), e a independência do loop principal (um fatiamento longo não bloqueia o pause).
**Commit:** `feat(agent): printer monitor, live snapshots, history and command lane`

### Task 5: App — clientes e tela Impressoras
**Files:** Create `app/src/printers/printersClient.ts`, `usePrinterStatus.ts`, `usePrintHistory.ts`, `PrintersScreen.tsx` (+ testes). Modify `app/src/App.tsx` e `app/src/app/AppShell.tsx` (aba "Impressoras"), mais `app/src/domain/types.ts` (PrinterStatus, PrintHistory, PrinterCommand, Agent.printers).
- `printersClient`: `listStatus()`, `watchStatus(cb)` (Realtime na tabela), `listHistory(printerId, limit)`, `snapshotUrl(path)` (signed de 5 min, com cache até expirar),
  `sendCommand(printerId, payload)` → cria o job `printer` (`requires: printer:<id>`) e devolve o id (acompanhe com o `useJob` da 1c),
  e `printerCapabilities(agents, printerId)` (de `agents.printers`).
- `PrintersScreen`: os cartões da spec (4.1), com o estado em cor, a barra de progresso, as temperaturas, a foto e "há X s", em ordem de impressoras ativas primeiro. Offline/sem agente aparece esmaecido.
- Testes com o supabase mockado.
**Commit:** `feat(app): printers screen with live status`

### Task 6: App — detalhe, câmera e controles
**Files:** Create `app/src/printers/PrinterDetail.tsx`, `CameraView.tsx`, `PrinterControls.tsx`, `useLiveSnapshots.ts` (+ testes). Modify a rota `impressora/:id` e as configurações de plataforma:
`app/android/app/src/main/AndroidManifest.xml` (`android:usesCleartextTraffic="true"`), `app/capacitor.config.*` (`android.allowMixedContent: true`) e a CSP/`img-src` do Tauri, se houver CSP.
- `CameraView`: tenta o `<img src={lanUrl}>` com timeout de 3 s (onLoad → "Ao vivo (rede local)"). No erro ou timeout, `useLiveSnapshots(printerId)` entra no canal privado `printer:<id>`,
  manda `viewing` a cada 10 s e recebe os `frame` → `data:image/jpeg;base64`, com "Atualizado há N s". Sem frame em 15 s → a última foto do bucket. Ao desmontar, sai do canal.
- `PrinterControls`: os botões por capability, as confirmações (cancelar, temperatura alta, mover eixos), o bloqueio de jog/home imprimindo ou pausado, e o estado por comando via `useJob`.
- `PrinterDetail`: o cabeçalho de status, a câmera, os controles e o histórico (20).
- Testes: o fallback LAN→broadcast→bucket (img onError/timeout com fake timers, canal mockado), os controles por capability, as confirmações, o bloqueio de jog durante a impressão e o envio do payload correto.
**Commit:** `feat(app): printer detail with camera and controls`

### Task 7: App — "Imprimir em…" e baixa ao terminar
**Files:** Create `app/src/printers/PrintToDialog.tsx`, `FinishedPrintsBanner.tsx` (+ testes). Modify `app/src/slice/SlicePanel.tsx` (botão no resultado), `app/src/project/FilesGallery.tsx`/`PartsList.tsx` (botão para os G-codes da peça), `app/src/app/AppShell.tsx` (badge) e `app/src/project/DeductDialog.tsx` (aceitar gramas vindas do histórico, se precisar).
- `PrintToDialog({ source: { jobFilesPath? | localFileId? }, fileName, toolCount, projectId?, partId? })`: lista as impressoras online e idle/finished com `upload`. Para a IFS, os selects de slot por ferramenta (o `toolCount` vem do parse do G-code/3MF).
  Confirmar: sobe o arquivo local para o `job-files` (o mesmo helper da 1c) se preciso → `sendCommand(print)` → acompanha. Com `partId`: a peça vira "Imprimindo"
  (acrescente o `PartStatus` 'printing' se não existir, com o rótulo "Imprimindo"; a Fase 2 trata 'printed' do mesmo jeito) e o projeto em Aprovado/Na fila → Imprimindo.
- `FinishedPrintsBanner`: os `print_history` com `deducted = false` e `result = completed` (Realtime). Para cada um, "X terminou Y — descontar N g?" com [Descontar] [Pular].
  Sem `partId`: o `DeductDialog` com as alocações de `suggestAllocations` usando o **local da impressora** (o `locationId` do agente dela) e as gramas por ferramenta (sem gramas: o campo manual por material).
  Com `partId`: a peça vira 'printed' e o desconto usa `deductForPart` (ids determinísticos, sem duplicar). Depois → `deducted = true`.
  A badge na aba Impressoras mostra a contagem.
- Testes: a lista de impressoras elegíveis, os slots IFS, o upload local → job, a peça → Imprimindo, e o banner (com e sem peça, pular).
**Commit:** `feat(app): send prints to printers and deduct filament when done`

### Task 8: Documentação e verificação final
- `agent/README.md`: o bloco `printers` do `agent.json` (Moonraker e Flashforge, onde achar o Check Code e o serial, e o modo LAN na AD5X), além da luz configurável.
- `docs/setup.md`: a seção "Impressoras (Fase 3)", com o `supabase db push`.
- `docs/release-checklist.md`: a seção "Fase 3" com o critério de pronto (spec, seção 8).
- Roadmap: a Fase 3 entregue, apontando para a spec.
- Rode tudo: app (vitest, tsc, oxlint, build), agent (test, tsc, oxlint, build) e deno.
**Commit:** `docs: phase 3 printers setup, checklist and roadmap`
