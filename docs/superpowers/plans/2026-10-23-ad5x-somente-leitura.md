# AD5X só leitura (TCP 8899 + câmera 8080, sem modo LAN)

## Objetivo
O PrintHub mostra status, progresso, temperaturas e câmera da AD5X **sem ativar o modo LAN** e sem mexer na nuvem da Flashforge. Pausar, cancelar, enviar e mover continuam só no Flash Studio e no celular.

## O que foi medido (23/10/2026, AD5X em 192.168.15.31, firmware 3.1.7, imprimindo)
- 8898 (HTTP do modo LAN): **fechada**. 8899 (TCP antigo): **aberta**. 8080 (câmera MJPEG): **aberta**.
- Na 8899, sem `M601` (tomar controle), cada comando abre uma conexão, envia `~CMD\r\n` e lê até a linha `ok`:

  ```
  ~M115 → Machine Type: Flashforge AD5X / Machine Name: AD5X / Firmware: v3.1.7 / SN: ... / Mac Address: ...
  ~M27  → SD printing byte 44/100 / Layer: 25/75
  ~M119 → MachineStatus: BUILDING / MoveMode: HOMING / Status: S:1 L:0 J:0 F:0 / LED: 1 / CurrentFile: Pecorella_luminosa_Base Pecorella .3mf
  ~M105 → T0:215.6/215.0 T1:0.0/0.0 B:45.1/45.0
  ```
- `http://IP:8080/?action=stream` → `multipart/x-mixed-replace`, primeiro JPEG em menos de 1 s.
- A impressão e o Flash Studio (só nuvem, `49.51.42.43:8083`) seguiram normais durante as consultas.
- Wi-Fi da impressora com ping alto (~350 ms) e que às vezes não responde: timeouts folgados.

## Regras do driver
- **Só `M115`, `M27`, `M119` e `M105`.** Nada de `M601`/`M602`, `G*`, `M104`, `M140`, `M146`, `M24`/`M25`/`M26`, upload.
- Uma conexão por consulta, fechada logo depois; nunca deixar conexão aberta (o firmware antigo aceita poucos clientes).
- Comandos em série, nunca em paralelo, dentro do mesmo driver.
- `capabilities: ['camera']`. O app já esconde os controles por capability (`PrinterControls.tsx`) e `commands.ts` recusa pausa, envio etc. com "Esta impressora não suporta ...". Os métodos de controle do driver também lançam erro, por segurança.

## Tarefas (TDD; em `agent/`, rodar `npx vitest run`, `npx oxlint` e `npx tsc -b` antes de cada commit)

### 1. Cliente TCP 8899 — `agent/src/printers/flashforgeTcp.ts`
- `queryTcp(host, cmd, { port = 8899, timeoutMs = 5000, connect? })`: abre socket (`node:net`), envia `~${cmd}\r\n`, junta a resposta até `/\bok\s*$/`, fecha; erro "Impressora sem resposta." em timeout/recusa. `connect` injetável para os testes.
- Lista branca: lança erro para qualquer comando fora de `M115|M27|M119|M105`.
- Testes com servidor `net.createServer` local: resposta em pedaços, timeout, conexão recusada, comando fora da lista.

### 2. Parsers puros — mesmo arquivo
- `parseM27` → `{ progress: 0..1, layer, layers }` (`SD printing byte 44/100`, `Layer: 25/75`).
- `parseM119` → `{ machineStatus, moveMode, currentFile }`.
- `parseM105` → `{ nozzle, nozzleTarget, bed, bedTarget }` (usar `T0` e `B`).
- `mapTcpState(machineStatus, moveMode)`: `BUILDING` → `printing`; `PAUSED` → `paused`; `READY` → `idle`; `BUSY` → `printing` (bloqueia como o HTTP); vazio → `offline`; desconhecido → `printing`. Os valores fora de `BUILDING` ainda **não foram vistos**: conferir na impressora parada e pausada antes de fechar o mapa (tarefa 6). **Feito em 29/10/2026:** `BUILDING`, `PAUSED` e `READY` confirmados na impressora; o mapa final (desconhecido → `idle` com mensagem) está em `flashforgeTcp.ts`.
- Fixtures com as respostas reais acima em `__fixtures__/ad5x-tcp-3.1.7.txt`.

### 3. Driver — `agent/src/printers/flashforgeReadonly.ts`
- `createFlashforgeReadonlyDriver({ host, cameraPort = 8080, tcpPort = 8899, ... })` implementando `PrinterDriver`.
- `status()`: `M119`, `M27`, `M105` em série → `PrinterStatus` (`elapsedS`/`remainingS` = null, `light` do `LED:`, `message` = null).
- `snapshot()`: reaproveitar o leitor de MJPEG do `flashforge.ts` (extrair para `mjpeg.ts` e usar nos dois drivers).
- `cameraStreamUrl()`: `http://host:8080/?action=stream`.
- `pause/resume/cancel/upload/setTemp/setLight/home/jog` → `throw new Error('A AD5X está em modo só leitura no PrintHub.')`; `fileGrams` → null.

### 4. Configuração — `config.ts`, `runtime.ts`, exemplos
- Novo driver `"flashforge-readonly"` com só `printerId` e `host` (sem serial, sem check code).
- `createDriver` escolhe o novo driver; `PublishedPrinter.driver` publica `"flashforge-readonly"`.
- App: aceitar o novo valor em `AgentPrinter.driver` (`app/src/domain/types.ts`) e conferir telas que fazem `driver === 'flashforge'`.
- Atualizar `agent.example.json`, `agent/README.md` e `__fixtures__/README.md` (8899 passa a ser usado, só leitura).

### 5. Revisão
- Subagente revisor (`model: "sonnet"`) conferindo a lista branca e que nenhum caminho envia comando de controle.

### 6. Verificação na impressora real (com o Pedro, impressão em andamento)
- Rodar o driver contra 192.168.15.31 por um script de linha de comando: status a cada 10 s por alguns minutos e um snapshot.
- Conferir no Flash Studio e no celular que pausa e controle continuam funcionando.
- Com a impressora parada (e, se o Pedro quiser, pausada por ele), registrar `M119` e fechar o `mapTcpState`.

## Fora deste plano
- Onde o agente roda: o notebook viaja. Precisa de uma máquina fixa na casa da AD5X (Pi ou PC) para o status valer o tempo todo.
- Tempo restante: a 8899 não informa; pode vir depois do arquivo fatiado (`fileGrams`/estimativa) se o PrintHub enviou o trabalho.
