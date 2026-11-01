# Moonraker: o agente acha a impressora sozinho na rede

## Objetivo
O agente encontra a Neptune 4 Pro pela rede, sem IP fixo, e a reencontra quando o IP muda. Nada muda nos roteadores.

## Por que
Na casa da Neptune, ela está no cabo de um Intelbras ACtion RF 1200 em modo "Repetidor Wi-Fi", ligado sem fio a um Huawei WiFi AX2 (DHCP `192.168.3.2–.254`).
- O repetidor troca o MAC de tudo o que está atrás dele pelo MAC dele (`18:0D:2C:8A:9B:30`). A reserva de IP por MAC no Huawei não funciona e poderia dar o mesmo IP a vários aparelhos.
- O `mkspi.local` (mDNS) não resolve nessa rede.
- Medido em 01/11/2026: a Neptune está em `192.168.3.20`, com Moonraker na porta **80** (a 7125 está fechada) e `/printer/info` → `hostname: "mkspi"`.
- A câmera funciona em `/webcam/?action=snapshot` e `/webcam/?action=stream`, mas `/server/webcams/list` vem vazio.

## Configuração
```json
{ "printerId": "seed-printer-n4pro", "driver": "moonraker", "discover": { "hostname": "mkspi" }, "apiKey": null,
  "camera": { "snapshotUrl": "/webcam/?action=snapshot", "streamUrl": "/webcam/?action=stream" } }
```
- `host` passa a ser opcional quando há `discover.hostname`. Os dois juntos: `host` é a primeira tentativa e a descoberta entra quando ele falha.
- As URLs da câmera podem ser caminhos relativos, resolvidos contra o host atual.

## Tarefas (TDD; em `agent/`, `npx vitest run`, `npx oxlint` e `npx tsc -b` verdes)

### 1. Descoberta — `agent/src/printers/discover.ts`
- `discoverMoonraker({ hostname, ports = [80, 7125], timeoutMs = 1500, concurrency = 32, fetch?, interfaces? })` devolve `{ host, others }` ou `null`.
  - Sub-redes: interfaces IPv4 não internas de `os.networkInterfaces()` (injetável). Ignorar `127/8`, `169.254/16` e `100.64/10` (Tailscale/CGNAT). Varrer só prefixos de `/22` a `/30`; maior que isso, varrer só o `/24` do próprio IP.
  - Para cada IP (menos o próprio) e porta: `GET http://ip[:porta]/printer/info`. Casa quando `result.hostname`, sem diferença de maiúsculas, é igual ao `hostname`.
  - Só GET, sem API key, sem nenhum outro caminho.
  - Para no primeiro achado por IP. Se houver mais de um IP com o mesmo hostname, devolve o primeiro em ordem numérica e lista os outros em `others`, para o aviso no log.
- Testes com `fetch` e `interfaces` falsos: acha na 80, acha na 7125, ignora hostname diferente, ignora resposta inválida e timeout, ignora as faixas excluídas, respeita a concorrência e lista os duplicados.

### 2. Driver que se reencontra — `agent/src/printers/discovering.ts`
- `createDiscoveringDriver({ hostname, initialHost?, make: (host) => PrinterDriver, discover, rediscoverMs = 60_000, now?, onHostChange?, log? })` implementa `PrinterDriver`.
  - `capabilities`: as de `make` (criar um driver "modelo" com host vazio só para ler `capabilities`, ou receber a lista pronta).
  - Começa por `initialHost`, se existir. Sem host, ou quando o `status()` do driver atual falha com "Impressora sem resposta.", roda `discover`. Roda no máximo uma vez por `rediscoverMs`, e chamadas ao mesmo tempo compartilham a mesma busca.
  - Achou um host diferente: cria o driver novo, chama `onHostChange(host)` e loga `Impressora <hostname> encontrada em <host>.`. Não achou: lança "Impressora sem resposta.".
  - Os demais métodos (`snapshot`, `pause`, `upload` etc.) delegam ao driver atual. Sem driver: `snapshot` → null, `cameraStreamUrl` → null e os outros lançam "Impressora sem resposta.".
- Testes com relógio falso: primeira descoberta, troca de IP, limite de frequência, busca compartilhada e falha sem achar.

### 3. Moonraker e configuração
- `moonraker.ts`: resolver também o `camera.streamUrl` da configuração com `resolveUrl`. O URL absoluto continua igual, e o caminho relativo vira URL do host. Com teste.
- `config.ts`: no driver `moonraker`, aceitar `discover: { hostname }` (string não vazia) com `host` opcional; erro se faltarem os dois. `MoonrakerPrinterConfig` ganha `host: string | null` e `discover: { hostname: string } | null`. Com testes.
- `runtime.ts`: `createDriver` usa `createDiscoveringDriver` quando há `discover`, com `make = (host) => createMoonrakerDriver({ ...opções, host })`. O `onHostChange` chama `republishIfChanged()`, para o app receber a URL nova da câmera.
- Atualizar `agent.example.json`, `agent.pi.example.json` (se fizer sentido) e `agent/README.md`.

### 4. Verificação na rede real (sessão principal, com o Pedro na casa da Neptune)
- Script `agent/scripts/moonraker-discover-check.mjs <hostname>`: roda a descoberta, imprime o host e a duração e chama `status()` uma vez.
- Esperado: `http://192.168.3.20` em poucos segundos e status coerente com o Fluidd.

## Fora deste plano
- Trocar o hostname `mkspi` (padrão das placas MKS) por um nome único, se um dia houver duas Neptune na mesma rede.
- Descoberta para a AD5X: o IP dela não mudou até agora.
