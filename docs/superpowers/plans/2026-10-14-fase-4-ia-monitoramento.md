# Fase 4 — IA de monitoramento: Plano de Implementação

> **Para agentes:** execute uma tarefa por vez, em ordem, com TDD (teste falhando → código → teste passando → commit).
> **Regra do Pedro:** todo subagente despachado usa `model: "sonnet"`.

**Goal:** Detector de falhas (o modelo ONNX do Obico) rodando no agente de cada casa. Ele gera os alertas, avisa pelo ntfy com os botões de ação (via edge function) e pausa sozinho se o aviso for ignorado. No app ficam o selo de IA, os alertas e as configurações.

**Spec:** `docs/superpowers/specs/2026-10-14-fase-4-ia-monitoramento.md` (leia antes de qualquer tarefa).

## Restrições globais
- As mesmas das Fases 1c e 3 para `agent/`, `app/` e `cloud/`.
- **Os pesos do modelo nunca entram no repositório.** Os testes usam mock do `onnxruntime-node` ou um modelo sintético gerado em tempo de teste.
- Nenhum código copiado do Obico (AGPL). O pré e o pós-processamento seguem a spec e são implementação própria.
- Os tokens de ação nunca aparecem em log. No banco, só o hash.

---

### Task 1: Migration + edge function `ai-action`
**Files:** Create `cloud/supabase/migrations/20261017000000_ai_alerts.sql`, `cloud/supabase/tests/ai_alerts_test.sql`, `cloud/supabase/functions/ai-action/index.ts`, `cloud/supabase/functions/_shared/ai/action.ts` (+ `action_test.ts`). Modify `cloud/supabase/config.toml` (`[functions.ai-action] verify_jwt = false`) e o CI do Deno se precisar incluir os novos testes.
- A migration cria `ai_alerts` (spec 4), com RLS por dono, Realtime e um índice `(owner_id, printer_id, created_at desc)`. Em `printer_status`, acrescenta `ai_state` (check) e `ai_score`. Também estende `jobs.kind` com `'notify'`, para o "Enviar teste".
- `_shared/ai/action.ts`: `handleAiAction(req, deps: { findAlert(id), markAlert(id, patch), createPauseJob(ownerId, printerId), now })`, que é pura e testável.
  Ela valida o body, aceita só alerta `open` com `created_at` de até 2 h, compara `sha256hex(token)` com `action_token_hash` em tempo constante e só então executa a ação.
  O token é invalidado no mesmo update (com a condição `status = 'open' and action_token_hash = <hash>`, para não rodar duas vezes). Resposta 200 com texto curto em pt-BR, 400/403/410 para os erros.
- `index.ts`: cria o client service role (`SUPABASE_SERVICE_ROLE_KEY` do ambiente) e injeta as deps. O job pause tem `owner_id` = dono do alerta, `kind 'printer'`, `requires 'printer:<id>'` e `payload { action: 'pause', printerId }`.
- Testes Deno: token certo → pause/ignore, token errado → 403, reuso → 410, expirado → 410 e body inválido → 400. pgTAP: RLS e checks. Valide a SQL com `libpg-query`.
**Commit:** `feat(cloud): AI alerts table and ai-action function`

### Task 2: Agente — modelo, pré/pós-processamento e inferência
**Files:** Create `agent/src/ai/model.ts` (download + sha256), `preprocess.ts`, `postprocess.ts`, `detector.ts` (+ testes). Modify `agent/package.json` (`onnxruntime-node`, `jpeg-js`), `agent/build.mjs` (`onnxruntime-node` external), `agent/src/config.ts` (o bloco `ai`), `agent/src/main.ts` (flag `--download-model`) e `agent/scripts/package-win.mjs`/`install-pi.sh` (a dependência entra no `node_modules`; o install-pi pergunta se deve baixar o modelo).
- `downloadModel({ url, sha256, dest, fetch, fs })`: baixa para `dest.tmp` (streaming) e confere o hash. Se bater, renomeia; se não, apaga e lança "Hash do modelo não confere". Testes com fetch/fs falsos.
- `preprocess(jpeg: Buffer, size = 416) → Float32Array` (CHW, RGB, /255) com `jpeg-js` + resize bilinear próprio. Testes: imagem sintética 2×2 → valores esperados, dimensões e canais.
- `postprocess(boxes, confs, { confThresh: 0.08, iou: 0.45 }) → { conf, box }[]`, com NMS próprio. Testes de caixas sobrepostas e limiar.
- `createDetector({ modelPath, threads, ort? })` → `{ detect(jpeg) → { score, detections } }`, onde score = min(1, Σ conf). O `ort` é injetável. Teste com um ort falso que devolve tensores com as formas da spec.
- Um teste opcional com o modelo real, `PRINTHUB_REAL_MODEL=1` (pulado por padrão).
**Commit:** `feat(agent): failure detection model download and inference`

### Task 3: Agente — vigilância, alertas, auto-pause e ntfy
**Files:** Create `agent/src/ai/scorer.ts`, `watcher.ts`, `alerts.ts`, `ntfy.ts`, `aiSettings.ts` (+ testes). Modify `agent/src/printers/runtime.ts` (inicia um watcher por impressora quando a IA está habilitada), `agent/src/printers/monitor.ts` (expõe o estado e o início da impressão; publica `ai_state`/`ai_score` no upsert), `agent/src/printers/commands.ts` (executa o job `notify` de teste → ntfy) e `agent/src/cloud.ts` (insert/update de `ai_alerts`, upload do snapshot do alerta, leitura de `records` kinds `printers`/`settings`).
- `scorer.ts` (puro): EWMA α 0,3, limiares por sensibilidade, N frames seguidos, os 90 s iniciais e a histerese do "ignorado" (spec 2.2). A API é `push(frameScore, tMs) → { smoothed, trigger: boolean }`, mais `ignore()` e `reset()`.
- `aiSettings.ts`: lê a cada 60 s `PrinterProfile.ai` (padrões da spec) e `ntfyServer`/`ntfyTopic`. Os erros de rede mantêm o último valor.
- `watcher.ts`: enquanto o estado é printing, a cada `intervalS` faz snapshot → detect → scorer. Se o snapshot ou a inferência levam mais que o intervalo, ele pula o ciclo, sem acumular. Publica `ai_state`/`ai_score` pelo monitor.
  - **Trigger** → `alerts.open` (se não há OPEN): sobe o snapshot, insere a linha com o hash do token, manda o ntfy com as actions (a URL da function vem de `config.supabaseUrl + '/functions/v1/ai-action'`) e agenda o auto-pause.
  - **Auto-pause:** depois de `autoPauseMin`, se o alerta ainda está `open` (relido da nuvem; sem rede, vale o estado local) e o smoothed está em ≥ 70% do limiar → `driver.pause()` → `auto_paused` → ntfy "Pausei a X". Com `autoPauseMin = 0`, nada disso acontece.
  - O alerta virou `ignored` (pelo app ou pelo ntfy, visto pelo Realtime ou pelo poll) → `scorer.ignore()`. A impressão terminou ou foi cancelada → `resolved` e `scorer.reset()`.
- `ntfy.ts`: `notify({ server, topic, title, message, priority, image?, actions? })` com os headers da spec. Faz 3 tentativas com backoff e nunca loga o token nem a URL com o body.
- Testes com fake timers e driver/cloud/ntfy falsos: o caminho completo do trigger → ntfy, o ignore com a histerese, o auto-pause aos 5 min (e o não-pause quando o score caiu), o auto-pause sem rede, a resolução no fim e o ciclo pulado quando a inferência demora.
**Commit:** `feat(agent): AI watcher with alerts, ntfy and auto-pause`

### Task 4: App — configurações de IA e notificações
**Files:** Modify `app/src/domain/types.ts` (`PrinterProfile.ai`, `CostSettings.ntfyServer/ntfyTopic`, `PrinterStatus.aiState/aiScore`, `AiAlert`), `app/src/settings/SettingsScreen.tsx` (o `PrinterRow` com as opções de IA; a seção nova "Notificações") e `app/src/db/seeds.ts` (os padrões). Create `app/src/settings/NotificationsSection.tsx` (+ testes).
- `NotificationsSection`: com o tópico vazio, mostra "Gerar tópico" (`printhub-` + 24 caracteres de `crypto.getRandomValues` em base32 minúsculo). Com o tópico, mostra o tópico, o servidor (editável), "Abrir no ntfy" (`openExternal('ntfy://' + host + '/' + topic)`; se o app não abrir, o fallback é `https://<server>/<topic>`), "Enviar teste" (cria o job `notify` para qualquer agente online, `requires: 'notify'`; o agente anuncia a capability `notify` quando tem um tópico) e "Gerar novo" (com confirmação).
- `PrinterRow`: o toggle "IA de falhas", o select de sensibilidade e "Pausar sozinho após (min)" (0 = só avisar).
**Commit:** `feat(app): AI and ntfy notification settings`

### Task 5: App — selo, alertas e ações
**Files:** Create `app/src/printers/aiClient.ts`, `useAiAlerts.ts`, `AiBadge.tsx`, `AiAlertBanner.tsx`, `AiAlertHistory.tsx` (+ testes). Modify `PrinterDetail.tsx`, `PrintersScreen.tsx` e `AppShell.tsx` (a badge soma os alertas OPEN).
- `aiClient`: `listAlerts(printerId, 20)`, `watchAlerts(cb)` (Realtime, canal com nome único), `ignoreAlert(id)` (update `status = 'ignored', resolved_by = 'app'` só se `open`) e `pauseFromAlert(alert)` (o `sendCommand` pause da Fase 3 + update `paused`/`app`).
- `AiBadge`: o estado e o score (a cor por faixa). Com `aiState` vazio ou `off` → "IA: desligada".
- `AiAlertBanner`: a foto (signed URL), "há N min", o score e os botões com estado de envio. Mostra também "Pausa automática em N min" (contagem regressiva a partir de `created_at` + `autoPauseMin`).
- `AiAlertHistory`: miniaturas, status em pt-BR e quem resolveu.
- No cartão da aba Impressoras: a borda vermelha e o selo "Possível falha" com alerta OPEN.
- Testes com o supabase mockado e fake timers para a contagem.
**Commit:** `feat(app): AI status badge, alert banner and history`

### Task 6: Documentação e verificação final
- `agent/README.md`: a seção "IA de falhas" (`--download-model`, licença AGPL do modelo do Obico, CPU/threads e intervalo).
- `docs/setup.md`: a seção "IA e notificações (Fase 4)", com o `supabase db push`, o deploy da function `supabase functions deploy ai-action --no-verify-jwt`, a instalação do ntfy no Android e a inscrição no tópico.
- `docs/release-checklist.md`: a seção "Fase 4" com o critério de pronto (spec, seção 10).
- Roadmap: a Fase 4 entregue.
- Rode tudo: app, agent e deno.
**Commit:** `docs: phase 4 AI monitoring setup, checklist and roadmap`
