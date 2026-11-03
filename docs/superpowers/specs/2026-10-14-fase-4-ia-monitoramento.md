# PrintHub — Fase 4: IA de monitoramento

- **Data:** 2026-10-14
- **Status:** Decisões do Pedro tomadas (ação, notificação, modelo e onde roda). Defaults técnicos abaixo.
- **Base:** Fase 3 (drivers, snapshots, lane de comandos) entregue.

## 1. Objetivo

Detectar falhas de impressão (o "espaguete": a peça soltou, extrusão no ar) pela câmera, **no agente de cada casa e sem depender de internet**.
Avisar no celular na hora e pausar sozinho se o aviso for ignorado.

## 2. Decisões

| Tema | Decisão |
|---|---|
| Ação | **Avisar e pausar se ignorar.** Notifica na hora. Se em **5 min** ninguém responder e a falha continuar, o agente pausa sozinho e avisa de novo. O tempo é configurável por impressora (0 = só avisar). |
| Notificação | **ntfy** (app gratuito no Android, sem conta). O agente publica num tópico secreto, e a notificação traz a foto e os botões **Pausar agora** / **Está tudo bem**. |
| Modelo | **O detector do Obico em ONNX** (YOLO, 1 classe "failure", entrada 416×416). Licença AGPL, usado só para uso pessoal. Os pesos **não** entram no repositório: o agente baixa na instalação e confere o SHA-256. |
| Onde roda | **No agente de cada casa**, na CPU (`onnxruntime-node`). Funciona sem internet, e só a notificação depende de rede. |

### 2.1 Modelo
- URL e hash oficiais (de `obico-server/ml_api/model/model-weights.onnx.{url,sha256}`):
  - `https://www.obico.io/static_pub/ml-models/model-weights-5a6b1be1fa.onnx`
  - SHA-256 `0a6ebd8e30dbf6a450c50f9c0a5406f04ba7eb1c99fd5996e888c78bb383b9aa`
- O agente roda `--download-model`, que baixa para `<baseDir>/models/failure.onnx` e confere o hash (um hash diferente apaga o arquivo e dá erro).
  A URL e o hash ficam configuráveis no `agent.json` (`ai.modelUrl` e `ai.modelSha256`) para as próximas versões.
- **Pré-processamento** (igual ao do Obico): decodificar o JPEG, redimensionar para 416×416 (bilinear), RGB, CHW, float32/255.
- **Saída:** `boxes [1, N, 1, 4]` (x1, y1, x2, y2 normalizados) e `confs [1, N, 1]`.
- **Pós-processamento** (implementação própria): descartar conf < 0,08 e aplicar NMS com IoU 0,45. O resultado é uma lista de `{ conf, box }`.
- A decodificação do JPEG usa `jpeg-js` (JS puro, roda no Pi), e o redimensionamento é próprio. Para fotos grandes, a imagem é reduzida antes por média de blocos. O pré-processamento e a inferência rodam num `worker_threads`, com timeout de 30 s, para não travar o agente.

### 2.2 Pontuação (implementação própria, sem copiar a do Obico)
- **Score do frame:** a soma das confs das detecções (com teto em 1).
- **Score suavizado:** EWMA com α = 0,3 sobre os frames da impressão atual.
- **Sensibilidade** por impressora:

  | Sensibilidade | Alerta (suavizado ≥) | Por N frames seguidos |
  |---|---|---|
  | baixa | 0,55 | 3 |
  | média (padrão) | 0,40 | 3 |
  | alta | 0,28 | 2 |

- **Ignorar o começo:** os primeiros 90 s da impressão não geram alerta (aquecimento, primeira camada). Fora dessa janela, o score continua sendo calculado e publicado.
- **"Está tudo bem":** silencia novos alertas daquela impressão até o score suavizado cair abaixo da metade do limiar e voltar a subir (histerese).

## 3. Fluxo

```
imprimindo → a cada 15 s: snapshot → inferência → score
  score ≥ limiar por N frames → alerta OPEN: foto no bucket + ntfy (Pausar agora / Está tudo bem) + realtime no app
     ├─ "Pausar agora" (ntfy ou app) → job printer:pause → alerta PAUSED
     ├─ "Está tudo bem" (ntfy ou app) → alerta IGNORED (silencia, com histerese)
     ├─ 5 min sem resposta e o score ainda ≥ 70% do limiar → o agente pausa localmente → AUTO_PAUSED + ntfy "Pausei a X"
     └─ a impressão termina ou cancela → RESOLVED
```
- **Política atual (GOAL 02/02.2, substitui a previsão histórica de pausa offline):** a pausa é enviada localmente pelo agente, mas exige configuração explícita confirmada na nuvem e alerta remoto aberto. Sem confirmação, não há nova pausa automática; cache conserva monitoramento e avisos possíveis, sem conceder permissão física.
- A autorização vale no máximo duas horas a partir da criação local anterior ao upload. O limite exato ainda é válido (expira quando idade > 2 h), como nas ações remotas; cada envio revalida prazo e expiração após as esperas. O relógio monotônico impede que ajustes do relógio civil estendam o ticket. Prazos de pausa aceitos: 0 a 120 minutos; 0 é só avisar; valores inválidos ou maiores não autorizam e não são convertidos em timers grandes.
- Nome e tempo não são ID universal do firmware. A geração observacional é invalidada por transições incompatíveis, troca de arquivo ou regressão relevante do tempo, inclusive amostras significativas atrasadas. Um segundo é a tolerância para quantização da telemetria; o máximo observado impede regressões acumuladas. Tickets invalidados nunca se vinculam à geração seguinte.
- Uma impressora só tem **um** alerta OPEN por vez.
- Blocos de configuração parciais são normalizados para só avisar no aplicativo e no agente. Salvar outros campos não promove autorização; escolher deliberadamente prazo positivo com IA ligada grava os campos completos. Opções completas válidas são preservadas, sem migração destrutiva.
- Revogação entre aparelhos depende de sincronização e da leitura pelo agente; não é instantânea. Comandos já transmitidos não são recolhidos. Aplicativo novo não corrige agentes antigos: uma implantação futura deve atualizar todos os agentes. Estas mudanças não autorizam implantação nem teste físico.
- **Robustez:**
  - As configurações de IA ficam em cache no disco do agente. Sem cache e sem nuvem, a IA fica desligada, e nada é pausado sem saber o que você escolheu.
  - Depois de uma pausa, o score zera e há um novo aquecimento de 90 s ao retomar.
  - Um alerta órfão (a impressora ficou offline por mais de 2 min, a impressão anterior ou com mais de 2 h) é resolvido pelo agente.
  - Um pause que não pegou em 60 s reabre o alerta.

## 4. Nuvem (migration nova)

- `ai_alerts`:
  - `id uuid pk`, `owner_id`, `printer_id text`, `created_at`, `score real`, `snapshot_path text`;
  - `status` ∈ {open, ignored, paused, auto_paused, resolved};
  - `resolved_at`, `resolved_by` ∈ {app, ntfy, agent, null};
  - `action_token_hash text` (SHA-256 de um token aleatório de 32 bytes, só para o ntfy);
  - `file_name` (o arquivo em impressão: o pause do ntfy só vale para a mesma impressão).
  - RLS por dono e Realtime.
- `printer_status` ganha `ai_state` ∈ {off, warming, watching, alert, error} e `ai_score real`.
- Edge function **`ai-action`** (Deno, `verify_jwt = false`, que é a URL pública chamada pelos botões do ntfy): `POST /ai-action { alertId, token, action: 'pause' | 'ignore' }`.
  - Compara `sha256(token)` com `action_token_hash` (comparação em tempo constante), só para alerta `open` com menos de 2 h.
  - `pause` → cria o job `printer` pause para o dono (service role) e marca `paused`. `ignore` → marca `ignored`.
  - Depois de usado uma vez, o token fica inválido (`action_token_hash = null`). As respostas são curtas em texto ("Pausando…", "Ok, ignorado").
- O snapshot do alerta vai para `cams/<uid>/<printerId>/alerts/<alertId>.jpg`. Ele também serve de base para treinar um modelo próprio no futuro.

## 5. Configuração

- **Por impressora (no app, sincronizado em `PrinterProfile.ai`):**
  `{ enabled: boolean (padrão true), sensitivity: 'baixa'|'media'|'alta' (padrão 'media'), autoPauseMin: number (padrão 5; 0 = só avisar) }`.
  O agente lê as impressoras pela tabela `records` (kind `printers`) a cada 60 s.
- **ntfy (no app, em `CostSettings`):**
  - `ntfyServer` (padrão `https://ntfy.sh`) e `ntfyTopic` (gerado pelo app: `printhub-` + 24 caracteres aleatórios).
  - Em Config → Notificações aparecem o tópico, o botão **"Abrir no ntfy"** (`ntfy://<server>/<topic>`) e um **"Enviar teste"** (cria um job `notify-test` que o agente executa).
  - O agente lê do `records` (kind `settings`).
- **No agente (`agent.json`):** `ai: { enabled: true, intervalS: 15, modelPath?: string, modelUrl?, modelSha256?, threads?: 2 }`.
  Sem modelo baixado → `ai_state = error` com a mensagem "Modelo não baixado: rode --download-model".

## 6. App

- **Detalhe da impressora (Fase 3):**
  - Um selo de IA no cabeçalho ("IA: observando · 0,12", "IA: aquecendo", "IA: desligada", "IA: alerta!").
  - Com alerta OPEN: um banner vermelho com a foto do alerta, o horário, o score e os botões **Pausar agora** (o job pause normal) e **Está tudo bem**. O alerta resolvido mostra o resultado.
  - O histórico de alertas mostra os últimos 20, com miniatura e status.
- **Aba Impressoras:** o cartão fica com borda vermelha e o selo "Possível falha" quando há alerta OPEN. A badge de navegação também conta os alertas OPEN.
- **Config → Impressoras:** as opções de IA de cada impressora (ligada, sensibilidade, pausar após N min).
- **Config → Notificações:** o tópico do ntfy, abrir, testar e gerar um novo.

## 7. Notificação ntfy

- Publicada com `POST <server>/<topic>`, corpo JPEG (a foto do alerta, ≤ 300 KB) e estes headers:
  - `Title: Possível falha na <impressora>`, `Priority: urgent` (4 no auto-pause), `Tags: warning`;
  - `Message: Score 0,52 · <arquivo> · pausarei em 5 min se você não responder`, `Filename: alerta.jpg`;
  - `Actions: http, Pausar agora, <fnUrl>, method=POST, body={...}, clear=true; http, Está tudo bem, <fnUrl>, method=POST, body={...}, clear=true`.
- O token vai **só** dentro do body da action, numa notificação que só quem conhece o tópico recebe. Ele é de uso único e expira em 2 h.
- Sem rede, o agente tenta reenviar 3 vezes com backoff, e a pausa automática funciona igual.

## 8. Testes

- **Pré e pós-processamento:** o resize bilinear (dimensões e valores), o layout CHW/normalização, o NMS (caixas sobrepostas) e o limiar de conf.
- **Inferência:** um modelo ONNX **sintético minúsculo** gerado no teste (ou mock do `onnxruntime`), com as mesmas formas de saída. O teste com o modelo real fica atrás de `PRINTHUB_REAL_MODEL=1`.
- **Score/estado:** EWMA, sensibilidades, os 90 s iniciais, a histerese do "Está tudo bem", o auto-pause aos 5 min só se o score continuar alto, e o fim da impressão → resolved (com fake timers).
- **ntfy:** os headers e o corpo exatos, o retry e a ausência do token em logs.
- **Edge function `ai-action`:** um token certo, errado, reusado e expirado, e o pause criando o job (mock do client).
- **App:** o selo, o banner com as ações, o cartão, as configurações de IA e o tópico do ntfy (gerar, abrir e testar).

## 9. Fora da Fase 4
- O treino de um modelo próprio (os snapshots de alerta ficam guardados para isso), GPU e detecção de outros defeitos (camadas desalinhadas, bolhas).
- O push nativo pelo Firebase.

## 10. Critério de pronto
- Durante uma impressão real, a IA mostra "observando" com o score ao vivo no app.
- Com uma falha simulada (um fio de filamento solto na frente da câmera), chega a notificação no ntfy com a foto e "Pausar agora" pausa a impressora.
- Com "Está tudo bem", ela não volta a avisar a cada frame.
- Ignorando a notificação por 5 min com a falha presente, a impressora pausa sozinha, inclusive com a internet da casa desligada.
