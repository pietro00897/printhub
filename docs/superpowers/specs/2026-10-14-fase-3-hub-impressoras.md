# PrintHub — Fase 3: Hub de impressoras e câmeras

- **Data:** 2026-10-14
- **Status:** Decisões do Pedro tomadas (câmera, comandos, AD5X, baixa). Defaults técnicos abaixo.
- **Base:** Fases 1a, 1b, 1c (agente + fila de jobs) e 2 (estoque) entregues.

## 1. Objetivo

Ver e controlar as impressoras das duas casas pelo app:
- o status ao vivo (estado, progresso, tempo restante, temperaturas, arquivo);
- a câmera;
- os comandos (pausar/retomar/cancelar, enviar e iniciar, temperaturas e luz, mover eixos e home);
- e, ao terminar, a sugestão de baixa de filamento no estoque.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Câmera | **Fotos de qualquer lugar e vídeo só na mesma rede.** O agente manda snapshots pela nuvem. Na mesma rede da impressora, o app abre o stream MJPEG direto da câmera. |
| Comandos | **Todos:** pausar/retomar/cancelar, enviar G-code e iniciar, temperaturas (bico e mesa), luz, mover eixos e home. Comandos de risco pedem confirmação. Mover eixos fica bloqueado durante a impressão. |
| AD5X | **Suportar os dois:** o driver **Flashforge** nativo (HTTP 8898 + Check Code, modo LAN) e o driver **Moonraker** (se tiver zMod). A escolha é por impressora. |
| Baixa | **Perguntar antes:** ao terminar a impressão, o app sugere o desconto (as gramas do G-code) no rolo do local, como na Fase 2. |

## 3. Arquitetura

```
impressora ◀─LAN─▶ agente da casa ──status/snapshot──▶ Supabase (printer_status, Realtime broadcast, print_history)
                                    ◀──comandos──────── jobs (kind 'printer', lane própria)
app ──comando──▶ jobs ;  app ◀── status/fotos (Realtime) ;  app ──LAN (mesma rede)──▶ stream MJPEG da câmera
```

### 3.1 Drivers (no agente)

A interface fica em `agent/src/printers/driver.ts`:
```ts
interface PrinterDriver {
  status(): Promise<PrinterStatus>            // normalizado
  snapshot(): Promise<Buffer | null>          // JPEG
  pause(): Promise<void>; resume(): Promise<void>; cancel(): Promise<void>
  upload(file: Buffer, name: string, opts: PrintOptions): Promise<void>   // envia e inicia
  setTemp(target: 'nozzle' | 'bed', celsius: number): Promise<void>
  setLight(on: boolean): Promise<void>
  home(axes: ('x'|'y'|'z')[]): Promise<void>
  jog(axis: 'x'|'y'|'z', mm: number): Promise<void>
  cameraStreamUrl(): string | null            // para a LAN
}
```
- **Moonraker** (Neptune 4 Pro; AD5X com zMod): `GET /printer/objects/query?print_stats&virtual_sdcard&extruder&heater_bed&display_status&webhooks`,
  `POST /printer/print/{pause,resume,cancel}`, `POST /printer/gcode/script` (M104/M140, SET_PIN/LED para a luz, G28, G91+G1+G90 para mover eixos),
  `POST /server/files/upload` (multipart, `print=true`), e `/server/webcams/list` para o `snapshot_url`/`stream_url`.
  Autenticação opcional por API key (`X-Api-Key`).
- **Flashforge** (AD5X com firmware original): HTTP 8898, sempre com `serialNumber` + `checkCode`. Endpoints `/detail` (status, temperaturas, progresso e `cameraStreamUrl`), `/control`
  (`jobCtl_cmd` pause/continue/cancel, luz, temperaturas e movimento conforme a spec), `/uploadGcode` (headers `printNow`, `useMatlStation`, `gcodeToolCnt` e `materialMappings` para a IFS)
  e `/printGcode`. A referência é o `endpoints_ad5x_1.2.1.yaml` de [Parallel-7/flashforge-api-docs](https://github.com/Parallel-7/flashforge-api-docs).
  O que a API HTTP não cobrir (por exemplo, mover eixos) usa o canal TCP 8899 com G-code (`~M...`), se a referência indicar. Se não houver jeito, a capability fica desligada e o app esconde o botão.
- Cada driver declara as `capabilities` (`pause`, `upload`, `temp`, `light`, `jog`, `home`, `camera`, `ifs`). O app só mostra o que existe.

### 3.2 Configuração no agente (`agent.json`)
```json
"printers": [
  { "printerId": "seed-printer-ad5x", "driver": "flashforge", "host": "192.168.0.50", "serialNumber": "...", "checkCode": "..." },
  { "printerId": "seed-printer-n4pro", "driver": "moonraker", "host": "192.168.0.60", "apiKey": null, "camera": { "snapshotUrl": null, "streamUrl": null } }
]
```
- O `printerId` é o id do `PrinterProfile` do app, então o custo e o perfil são os mesmos.
- **Os segredos (Check Code, API key) ficam só no agente.** A nuvem nunca os recebe.
- O agente publica em `agents.printers` (jsonb): `[{ printerId, driver, capabilities, cameraStreamUrl }]`.

### 3.3 Nuvem (migration nova)
- `printer_status` (pk `printer_id`, `owner_id`, `agent_id`, `state` ∈ {offline, idle, printing, paused, finished, error}, `progress` 0–1, `file_name`, `elapsed_s`, `remaining_s`,
  `nozzle`/`nozzle_target`/`bed`/`bed_target`, `light`, `message`, `snapshot_path`, `updated_at`), com RLS por dono e Realtime.
- `print_history` (`id`, `owner_id`, `printer_id`, `file_name`, `started_at`, `finished_at`, `result` ∈ {completed, cancelled, error},
  `grams` jsonb `[{tool, grams}]` ou null, `project_id`/`part_id` null, `deducted` bool), com RLS e Realtime.
- A tabela `jobs` ganha o kind `'printer'` (alterar o check). O `requires` = `'printer:<printerId>'`.
  Payload `{ action: 'pause'|'resume'|'cancel'|'print'|'temp'|'light'|'home'|'jog', ... }`.
- O bucket privado `cams` guarda o último snapshot por impressora: `<uid>/<printerId>/latest.jpg` (sobrescrito, 1 arquivo por impressora).

### 3.4 Agente: monitor e comandos
- **Monitor:** um poll do driver a cada 5 s (2 s quando há espectadores, ver abaixo). O agente faz upsert em `printer_status` só quando algo muda (estado, progresso ±1%, temperatura ±1 °C) ou a cada 60 s.
  Impressora inalcançável por 3 polls → `offline`.
- **Snapshots:**
  - Imprimindo: um a cada 60 s no bucket `cams` (atualiza `snapshot_path`).
  - **Ao vivo:** o app avisa que alguém está olhando enviando `viewing` num canal Realtime privado `printer:<uid>:<printerId>`.
    Enquanto houver um `viewing` nos últimos 30 s, o agente manda um JPEG redimensionado para no máx. 640 px e ≤ 150 KB pelo **broadcast** desse canal, a cada 2 s.
    A redução usa `sharp`; se não instalar no Pi, o agente pede o snapshot pequeno à câmera ou pula.
- **Transições:** printing → finished/cancelled/error grava `print_history` (`grams` do metadata do arquivo quando disponível: no Moonraker, `filament_weight_total`/por extrusor do `server/files/metadata`; no Flashforge, o arquivo que o agente enviou, lido com o `parseSlicedFile`).
  Um print iniciado pelo app carrega `projectId`/`partId` do payload.
- **Lane de comandos:** um **segundo loop** de claim só com as capabilities `printer:*` (independente do loop de fatiar/mercado), para pausar não esperar um fatiamento de 15 min.
  Um comando executa em até 10 s, `finish` com o novo status, e erro → `fail` com a mensagem do driver.
- **`print`:** payload `{ path (job-files), fileName, projectId?, partId?, ifs?: { toolSlots: number[] } }`. O agente baixa e envia ao driver com `printNow`. Ele só apaga o arquivo da nuvem com `cleanup: true`, que o app manda quando ele mesmo subiu o arquivo. As saídas de fatiamento ficam para o "Baixar G-code". Recusa se a impressora não está idle/finished.

## 4. App

### 4.1 Tela **Impressoras** (aba nova)
- Um cartão por impressora (PrinterProfile com status conhecido): nome, casa, estado (cor), arquivo, a barra de progresso, o restante/ETA, bico/mesa (atual/alvo), a última foto (signed URL do `cams`, renovada) e "há 12 s".
  Sem agente/status: "Sem agente configurado".
- Toque → **Detalhe da impressora**:
  - **Câmera:** tenta primeiro o stream LAN (`<img src=cameraStreamUrl>` com timeout de 3 s). Se carregar, mostra "Ao vivo (rede local)".
    Se não, muda para **fotos ao vivo** via broadcast (envia `viewing` a cada 10 s enquanto a tela está aberta), com "Atualizado há 2 s". Sem nada: a última foto do bucket.
  - **Controles** (só as capabilities do driver): Pausar/Retomar e Cancelar (com confirmação "Cancelar a impressão de X?");
    as temperaturas de bico e mesa (campo + Aplicar; limites de 0–300 °C no bico e 0–120 °C na mesa; confirmação acima de 260/100); a Luz (toggle);
    e **Mover eixos** (recolhível): home X/Y/Z/todos, ±0,1/1/10 mm por eixo, desabilitado imprimindo ou pausado, e o aviso "Confira que a mesa está livre".
  - Cada comando mostra o estado do job (enviando/feito/falhou + mensagem).
  - **Histórico:** as últimas 20 impressões (`print_history`) com o resultado, a duração e as gramas.
- **Mixed content:** o app no Android (Capacitor) precisa de `android:usesCleartextTraffic` / `allowMixedContent` para mostrar o stream `http://` da LAN, e o Tauri precisa permitir `img-src http:`. Configure os dois.

### 4.2 Enviar para imprimir
- Na peça do projeto (G-code anexado local ou saída de fatiamento) e no resultado do "Fatiar no agente": o botão **"Imprimir em…"** abre a escolha da impressora (só as online e idle, com driver que tenha `upload`).
  Para a AD5X com IFS e o G-code com mais de 1 ferramenta: um select de slot (1–4) por ferramenta, com padrão 1, 2, 3, 4.
- O app sobe o arquivo para o `job-files` (se ainda não estiver lá) e cria o job `printer` `print` com `projectId`/`partId`. Ao iniciar, a peça vai para "Imprimindo"
  (o status do **projeto** muda para Imprimindo se estava em Aprovado/Na fila).

### 4.3 Baixa ao terminar
- Um `print_history` novo com `deducted = false` e `result = completed` → aparece um aviso no app (banner na aba Impressoras + badge na navegação): "Neptune terminou peça.gcode — descontar 42 g do estoque?".
  Ele abre o `DeductDialog` da Fase 2 com as gramas por ferramenta (sem gramas no arquivo, com o campo manual) e as sugestões de rolo pelo local da impressora.
  Confirmar ou Pular grava `deducted = true`.
- Com `partId`: o app marca a peça como Impressa e reaproveita o fluxo de desconto da peça (ids determinísticos), para não descontar duas vezes. O `print_history.deducted` vira true.

## 5. Erros e segurança
- Os comandos só chegam a agentes do próprio usuário (RLS + `requires`). Os segredos das impressoras não saem da LAN.
- Antes de executar, o agente valida os limites (temperatura, distância de jog ≤ 50 mm, eixos válidos) e recusa jog/home durante a impressão, independentemente do app.
- Impressora offline → o comando falha com "Impressora sem resposta". A fila não acumula comandos velhos: um job `printer` com mais de 2 min `queued` é descartado pelo agente com "Comando expirou".

## 6. Testes
- **Drivers:** servidores HTTP falsos (Moonraker e Flashforge) com respostas gravadas, cobrindo o mapeamento de status, cada comando (URL, corpo e headers com o checkCode) e o upload multipart com os headers da IFS.
- **Monitor:** as transições → `print_history`, upsert só na mudança, offline após 3 falhas, e espectadores → broadcast a cada 2 s (fake timers).
- **Lane de comandos:** independente do loop principal, com a validação de limites e a expiração.
- **App:** cartões (estados), detalhe (fallback de câmera LAN→broadcast→bucket, controles por capability, confirmações), "Imprimir em…" (slots IFS) e a baixa ao terminar (com e sem peça).

## 7. Fora da Fase 3
- A IA de monitoramento e a pausa automática (Fase 4). Os snapshots desta fase servem de base.
- Vídeo ao vivo pela internet (WebRTC/TURN).
- O controle da IFS além do mapeamento de slots no envio (carregar/descarregar filamento).

## 8. Critério de pronto
- Do celular, fora de casa: ver as duas impressoras com o status e a foto atualizada a cada ~2 s com a tela aberta.
- Em casa (mesma rede): vídeo ao vivo da câmera da Neptune e da AD5X.
- Pausar e retomar a AD5X (driver Flashforge) e a Neptune (Moonraker) pelo app.
- Fatiar um STL no agente → "Imprimir em AD5X" com 2 cores mapeadas para os slots 1 e 3 → a impressão começa.
- Ao terminar, o app pergunta e desconta as gramas do rolo da casa.
