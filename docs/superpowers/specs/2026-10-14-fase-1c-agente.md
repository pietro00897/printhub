# PrintHub — Fase 1c: Agente, fila de jobs, fatiamento de STL e Amazon

- **Data:** 2026-10-14
- **Status:** Decisões do Pedro tomadas (sistemas, fatiadores, execução, Amazon). Defaults técnicos abaixo.
- **Base:** `2026-10-13-printhub-design.md` (seção 3.3), Fases 1a, 1b e 2 entregues.

## 1. Objetivo

Um **agente** por casa, sempre ligado, que executa trabalhos pedidos pelo app através de uma **fila na nuvem**:
1. **Fatiar STL/3MF não fatiado** com o fatiador certo da impressora e devolver horas, gramas e o G-code para o orçamento ou projeto.
2. **Pesquisar a Amazon BR** (e a Shopee, quando a edge function for bloqueada) com um navegador headless, sem derrubar nada se bloquear.

O agente abre **só conexões de saída** para o Supabase. Não há porta aberta no roteador.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Onde roda | **Windows** no PC da Casa A e no notebook da Casa B, mais um **Raspberry Pi** de reserva (Linux ARM64). |
| Fatiadores | **Os dois:** OrcaSlicer e Orca-Flashforge. Cada impressora indica qual usar (padrão: AD5X → Orca-Flashforge, Neptune → OrcaSlicer). |
| Execução | **App na bandeja** no Windows (ícone com status, pausar, abrir logs, iniciar com o login). No Raspberry Pi, o mesmo agente roda **sem interface** (`--headless`) como serviço systemd. |
| Amazon | **Raspagem leve no agente:** um navegador headless, uma busca por vez, cache de 24 h e intervalo mínimo de 20 s entre buscas. Bloqueio/captcha → `blocked` + link "Ver na Amazon". |

## 3. Arquitetura

```
app (PC/celular) ──insere job──▶ Supabase: jobs  ◀──claim/heartbeat/result── agente (Casa A / Casa B / Pi)
                 ◀──realtime────            job-files (bucket privado, temporário)
```

- **Tecnologia do agente:** Node 22 + TypeScript em `agent/` (monorepo), com o mesmo `@supabase/supabase-js`.
  Ele reaproveita o leitor de arquivos fatiados do app (`app/src/parser`), importado pelo bundler.
- **Bandeja:** `systray2` (binários prontos do tray para Windows). Sem bandeja no Linux headless.
- **Navegador:** `playwright-core` com um navegador **já instalado**: Microsoft Edge no Windows (`channel: 'msedge'`) e `chromium` do apt no Pi (`executablePath`). Não há download de navegador.
- **Distribuição:**
  - Windows: um `.zip` com `node.exe` portátil, o bundle `agent.mjs` (esbuild), os binários do tray e o `PrintHub Agente.cmd`. O primeiro start cria o atalho em `shell:startup`.
  - Pi: o mesmo bundle + `install-pi.sh` (instala o Node 22, o chromium e uma unidade systemd).
  - O CI gera os dois artefatos na tag.

## 4. Nuvem (migration nova)

### 4.1 Tabelas
```sql
agents (id uuid pk, owner_id, name text, location_id text null, platform text,  -- 'win32' | 'linux-arm64' | ...
        version text, capabilities text[],   -- 'slice:orca', 'slice:orca-flashforge', 'market:amazon', 'market:shopee'
        presets jsonb,                       -- perfis encontrados (ver 5.2)
        paused bool default false, last_seen timestamptz, created_at)
jobs   (id uuid pk, owner_id, kind text,     -- 'slice' | 'market'
        status text,                         -- queued | running | done | failed | cancelled
        requires text,                       -- capability exigida, ex.: 'slice:orca-flashforge'
        payload jsonb, result jsonb, error text,
        agent_id uuid null, attempts int default 0,
        created_at, claimed_at, heartbeat_at, finished_at)
```
RLS: só o dono, nas duas tabelas. Realtime habilitado em `jobs`.

### 4.2 Funções
- `claim_job(p_agent uuid, p_caps text[]) returns jobs`: pega o job `queued` mais antigo cujo `requires` está em `p_caps`
  (`for update skip locked`). Marca `running`, o `agent_id`, `claimed_at`, `heartbeat_at` e `attempts + 1`.
- `requeue_stale_jobs()`: um job `running` com `heartbeat_at` mais velho que 3 min volta para `queued` (se `attempts < 3`), ou vira `failed` com "Agente parou de responder".
  Os próprios agentes chamam isso a cada minuto, então não depende de cron.
- Os jobs com mais de 30 dias são apagados pela mesma função.

### 4.3 Storage
- Bucket **privado** `job-files`, com caminho `<uid>/<jobId>/<arquivo>` e limite de 50 MB por arquivo.
- O app envia o STL/3MF de entrada. O agente grava o G-code ou 3MF fatiado de saída.
- A **limpeza** cabe ao agente: ao concluir, ele apaga a entrada. Os arquivos de saída ficam 7 dias, e o agente varre e apaga os mais velhos uma vez por dia.

## 5. Agente

### 5.1 Configuração (`agent.json`, ao lado do executável no Windows; `/etc/printhub-agent.json` no Pi)
```json
{
  "name": "PC Casa A",
  "locationId": "seed-location-casa-a",
  "supabaseUrl": "...", "supabaseAnonKey": "...",
  "slicers": {
    "orca": { "exe": "C:\\Program Files\\OrcaSlicer\\orca-slicer.exe", "profilesDir": "C:\\PrintHub\\perfis\\orca" },
    "orca-flashforge": { "exe": "C:\\Program Files\\Orca-Flashforge\\orca-flashforge.exe", "profilesDir": "C:\\PrintHub\\perfis\\orca-flashforge" }
  },
  "market": { "amazon": true, "shopee": true, "browser": "msedge" }
}
```
- **Login:** na primeira execução, o agente pede o e-mail e a senha do Pedro (bandeja: uma janela do navegador local em `http://127.0.0.1:<porta>`; headless: o prompt do terminal no `--login`).
  Guarda só a **sessão** (refresh token) em `session.json`, protegido pela DPAPI do Windows (`CryptProtectData`, via um pequeno helper PowerShell) ou com `chmod 600` no Pi. A senha não é guardada.
- **Capabilities** são detectadas na inicialização: um fatiador entra se o `exe` existe e responde ao `--help`. A Amazon/Shopee entra se o navegador abre.

### 5.2 Perfis de fatiamento
- O Pedro exporta do Orca/Orca-Flashforge os perfis de **impressora**, **processo** e **filamento** (JSON) para `profilesDir/{machine,process,filament}/`.
- O agente lista esses arquivos (nome + caminho relativo) e publica em `agents.presets`:
  `{ "orca": { "machine": ["Neptune 4 Pro 0.4"], "process": ["0.20mm Standard"], "filament": ["PLA Genérico"] }, "orca-flashforge": {...} }`.
- O app escolhe os perfis pelo nome. O agente resolve o nome para o arquivo local. Se um nome não existe no agente que pegou o job → falha clara "Perfil X não encontrado neste agente".

### 5.3 Execução de jobs
- **Loop:** assinatura Realtime em `jobs` (insert) + polling de 30 s como reserva. Um job por vez por agente. Sem job claimed: `claim_job`. Heartbeat a cada 30 s enquanto roda.
  Pausado (bandeja) → não faz claim.
- `last_seen` atualizado a cada 30 s. O app considera online se < 90 s.
- **slice** — payload: `{ slicer, inputPath, fileName, machine, process, filaments: string[], plate: 0 }`
  1. Baixa a entrada para uma pasta temporária.
  2. Roda `<exe> <entrada> --load-settings "machine.json;process.json" --load-filaments "f1.json;f2.json" --slice 0 --export-3mf saida.gcode.3mf --outputdir <tmp>`
     com timeout de 15 min. Os flags exatos ficam isolados num `slicerCommand(kind, args)`, testado, porque mudam entre versões.
  3. Lê a saída com o `parseSlicedFile` do app (o mesmo leitor de 3MF fatiado), sobe `saida.gcode.3mf` para o `job-files` e grava o `result`:
     `{ parsed: ParsedSlice, outputPath, outputName, log: últimas 50 linhas }`.
  4. Erro do fatiador (exit ≠ 0, timeout, saída sem G-code) → `failed`, com a mensagem e as últimas linhas do log.
- **market** — payload: `{ source: 'amazon' | 'shopee', keywords }`
  - Com cache de 24 h por (fonte, palavras normalizadas), devolve o cache.
  - Senão, espera o intervalo mínimo, abre a página de busca, extrai até 20 anúncios (título, preço, link, imagem) com seletores isolados por fonte (`amazon.ts`, `shopee.ts`) e devolve um `MarketSourceResult` (mesmo formato da 1a, com estatística e outliers iguais).
  - Captcha, página de robô ou 0 seletores encontrados → `status: 'blocked'`. Isso não conta como falha do job.
- **Cancelamento:** o app pode marcar `cancelled`. O agente checa no heartbeat e mata o processo do fatiador.

### 5.4 Bandeja (Windows)
Ícone com tooltip "PrintHub Agente — Ocioso / Fatiando peça.stl / Pausado / Sem conexão". O menu tem:
Pausar/Retomar, Abrir pasta de logs, Abrir configuração, Entrar novamente, Iniciar com o Windows (liga/desliga) e Sair.
O log fica em `logs/agent-AAAA-MM-DD.log`, com rotação de 7 dias.

## 6. App

- **Config → Agentes:** a lista de agentes com nome, local, online/offline (último contato), versão, capacidades e perfis disponíveis, mais os botões Pausar/Retomar e Remover.
  Também o mapeamento **impressora → fatiador** (`PrinterProfile.slicer: 'orca' | 'orca-flashforge'`) e os **perfis padrão por impressora** (máquina, processo, filamento).
- **Orçamento rápido e peça do projeto:** o seletor de arquivo passa a aceitar **`.stl`** e **`.3mf` não fatiado**.
  - Ao escolher, aparece o painel **"Fatiar no agente"**: impressora (do formulário), fatiador (vem da impressora), perfis de máquina/processo/filamento (pré-preenchidos pelos padrões), e o botão **Fatiar**.
  - Fatiar = upload para o `job-files` + insert em `jobs` com `requires: 'slice:<fatiador>'`. O status ao vivo (Realtime) mostra:
    "Na fila (nenhum agente online)", "Fatiando no PC Casa A… 1:20" ou "Pronto".
  - Pronto → aplica `result.parsed` como o leitor de arquivo da 1a (horas, gramas, impressora), com o botão **"Baixar G-code"**
    (download do arquivo de saída por signed URL). Na peça do projeto, ele também oferece **anexar o G-code** como arquivo do projeto (fluxo da 1b).
  - Falhou → a mensagem + "Ver log" + "Tentar de novo". Offline → "Fatiar precisa de internet".
  - O app só cria o job se existir um agente com a capability visto nas últimas 24 h. Senão, mostra "Nenhum agente com <fatiador> configurado".
- **Mercado (1a):** o bloco ganha a fonte **Amazon**. Quando o usuário compara, o app chama a edge function (ML + Shopee) **e** cria um job `market/amazon`.
  Se a Shopee da edge veio `blocked` e há agente com `market:shopee`, ele cria também um job `market/shopee` e substitui o resultado quando o job chega.
  Cada fonte mostra o próprio estado (carregando no agente / ok / bloqueado → link). Sem agente online: a Amazon mostra só o link "Ver na Amazon".
  O resultado entra no `MarketSearch` salvo, como uma fonte a mais (`MarketSource` += `'amazon'`).

## 7. Erros e limites

- Nada bloqueia o orçamento: jobs são opcionais e o preenchimento manual continua valendo.
- Um job sem agente fica `queued` por até 24 h. Depois disso, `requeue_stale_jobs` o marca `failed` ("Nenhum agente pegou o trabalho").
- Arquivo > 50 MB → "Arquivo grande demais para fatiar pela nuvem (máx. 50 MB)".
- Raspagem: respeitar o intervalo, nunca paralelizar e usar um user-agent normal do navegador instalado. Sem rotação de proxy nem resolução de captcha.

## 8. Testes

- **Agente (Vitest):**
  - `slicerCommand` (os dois fatiadores), resolução de perfis, a capability detection com fs/spawn mockados e o loop de jobs com um cliente Supabase falso (claim, heartbeat, done, failed, cancel).
  - Parse de HTML gravado da Amazon e da Shopee (fixtures em `agent/src/market/__fixtures__`), incluindo a página de captcha.
  - O cache e o intervalo.
- **Nuvem:** testes SQL do `claim_job` (sem disputa: dois claims seguidos pegam jobs diferentes; `requires` filtra) e do `requeue_stale_jobs`, via `supabase test db` (pgTAP), rodando no CI se o Supabase CLI estiver disponível. Se não estiver, ficam documentados para rodar à mão.
- **App:** o painel "Fatiar no agente" (estados, aplicar resultado), a tela de Agentes e o MarketPanel com a fonte Amazon (job mockado).

## 9. Fora da 1c

- Controle de impressoras e câmeras (Fase 3). O agente já nasce com a estrutura de "drivers", mas sem nenhum.
- Fatiamento multicolor com mapeamento de slots da AD5X além do que os perfis de filamento já fazem.
- Instalador `.msi`/assinado. Fica no `.zip` + atalho de inicialização.

## 10. Critério de pronto

- No celular, escolher um STL num orçamento → "Fatiar" → em menos de 2 min o PC da Casa A devolve as horas e as gramas, e o preço aparece.
- A mesma peça, com a impressora AD5X, sai fatiada pelo Orca-Flashforge. Com a Neptune, sai pelo OrcaSlicer.
- Comparar o preço mostra Mercado Livre, Shopee e Amazon. Com o agente desligado, a Amazon vira só o link.
- Desligar o PC no meio de um fatiamento → em até 3 min o job volta para a fila e outro agente (ou o mesmo, ao voltar) termina.
- O Raspberry Pi roda headless e atende pesquisas de mercado.
