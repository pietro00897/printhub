# PrintHub — Design

- **Data:** 2026-10-13
- **Status:** Aprovado no brainstorming; aguardando revisão final da spec
- **Dono:** Pedro (usuário único)

## 1. Visão

App pessoal para gerenciar impressão 3D em duas casas:

1. **Orçamento/calculadora** — preço de projeto na mão, do celular ou do PC.
2. **Estoque de filamentos** — rolos, quanto resta e em qual casa estão.
3. **Hub de impressoras** — status, câmera e controle de N impressoras.
4. **Monitoramento por IA** — detectar falhas pela câmera e pausar a impressão.

Esta spec define a **arquitetura geral** e detalha a **Fase 1a**. As demais fases
ganham spec própria (spec → plano → implementação) quando chegar a vez delas.

## 2. Contexto

| Local | Impressora | Firmware / integração | Máquina sempre ligada |
|---|---|---|---|
| Casa A (principal) | Flashforge AD5X (multicolor, IFS) | Firmware Flashforge; API local não oficial (HTTP 8898 + TCP 8899, autenticação por Check Code, exige modo LAN). zMod (Klipper/Moonraker) é opcional, não premissa | PC do Pedro |
| Casa B (fins de semana) | Elegoo Neptune 4 Pro | Klipper + Moonraker (API aberta) | Notebook velho (preferido: CPU para IA, bateria funciona como no-break). Raspberry Pi como reserva |

- As duas impressoras têm câmera.
- Filamentos viajam entre as casas.
- Celular: Android.
- Usuário único. Clientes só acessam o link público de orçamento.

## 3. Arquitetura

```
printhub/            (monorepo privado no GitHub)
├── app/      React + TypeScript → Tauri (.exe Windows) e Capacitor (.apk Android)
├── agent/    serviço local, um por casa (entra a partir da Fase 1c)
├── cloud/    Supabase: migrações SQL, edge functions, políticas RLS
└── docs/
```

### 3.1 App
- Uma base React + TypeScript, com layouts responsivos (celular e PC) e o mesmo comportamento nas duas plataformas.
- Empacotamento: **Tauri** no Windows e **Capacitor** no Android. O Capacitor foi escolhido por ter plugins mobile mais maduros (NFC, push, arquivos, segundo plano). Código nativo (Rust/Kotlin) fica liberado quando precisar.
- O app fala **só com a nuvem**, nunca direto com impressoras ou agentes.
- Armazenamento local em **IndexedDB (Dexie)**: configurações, catálogo, orçamentos e flag `dirty` para sincronização. Funciona igual no WebView do Tauri e do Capacitor, sem plugin nativo. *(Revisão de 2026-10-13: substitui o SQLite, que exigiria dois plugins diferentes.)*

### 3.2 Nuvem (Supabase, plano gratuito)
- **Postgres:** uma tabela genérica `records (owner_id, kind, id, data jsonb, updated_at, deleted, synced_at)`, que espelha as entidades da seção 4 como documentos. RLS restringe ao dono. A função `push_records` aplica "vence o `updated_at` mais recente" no servidor. O pull usa `synced_at`, carimbado pelo servidor, para não perder registros de aparelhos com relógio atrasado.
- **Auth:** uma conta (Pedro), com e-mail e senha.
- **Storage:** bucket público `quote-pdfs`. O **link público do orçamento é o PDF** em `<uid>/<token de 128 bits>.pdf`, impossível de adivinhar e sem necessidade de hospedar página web. Arquivos de projeto (1b) ficam só no aparelho; a nuvem guarda os metadados e a miniatura.
- **Edge function** `market-search`: Mercado Livre (API oficial) + Shopee (melhor esforço).
- *(Revisão de 2026-10-13: a função `public-quote` foi removida. O Supabase não serve HTML no domínio padrão, e o PDF público cumpre o papel.)*
- **Fila de tarefas** (tabela `jobs`, a partir da 1c): o app cria tarefas e os agentes consomem.

### 3.3 Agente (a partir da Fase 1c)
- Roda no PC (Casa A) e no notebook (Casa B). Abre só conexões de saída para o Supabase, sem portas abertas no roteador.
- Fase 1c: fatiar STL (OrcaSlicer CLI) e raspar marketplaces.
- Fase 3+: um **driver por marca** de impressora (Moonraker, Flashforge HTTP/TCP), cada um isolado atrás de uma interface comum, para que a mudança de firmware de uma marca afete só o driver dela.
- Fase 4: inferência de IA local, para que a pausa funcione mesmo sem internet.

## 4. Modelo de dados (Fase 1a)

| Entidade | Campos |
|---|---|
| `printer_profile` | id, nome, potência média (W), valor de compra (R$), vida útil (h), manutenção (R$/h), filamento padrão. Seed: Neptune 4 Pro, AD5X |
| `filament` | id, marca, tipo (PLA/PETG/…), cor (nome + hex), preço pago (R$), peso do rolo (g); `price_per_kg` derivado; arquivado (bool) |
| `cost_settings` | registro único: tarifa (R$/kWh), valor/hora da mão de obra, taxa de falha padrão (%), margem padrão (%), embalagem padrão (R$), cidade/UF opcional para o cabeçalho do PDF |
| `sales_channel` | id, nome (Direto, Mercado Livre, Shopee…), comissão (%), taxa fixa (R$). Editável; seed com valores atuais |
| `quote` | id, cliente (texto, opcional), descrição, quantidade, canal, impressora, horas de impressão, horas de mão de obra (opcional, padrão 0), embalagem, frete, overrides (JSON de taxa de falha/margem por orçamento), snapshot (JSON com todos os valores e preços usados), preço final (R$, editável), status (rascunho/enviado/aprovado/recusado), token público, criado/atualizado em |
| `quote.materials` | lista embutida no orçamento: [{filament_id, gramas (inclui purga)}] |
| `market_search` | id, quote_id (opcional), palavras-chave, criado em, resultados (JSON por marketplace: mín/mediana/máx, até 20 anúncios {título, preço, link, imagem}, status ok/bloqueado/erro) |

Entidades futuras (fora da 1a): `project`, `part`, `file`, `photo` (1b); `spool`, `location` (2); `printer`, `agent`, `job` (1c/3).

## 5. Motor de cálculo

Função pura em TypeScript, `calculateQuote(input, settings) → breakdown`, sem I/O.

```
filamento    = Σ (gramas_i × preço_kg_i / 1000)
energia      = horas × (potência_W / 1000) × tarifa
desgaste     = horas × (valor_impressora / vida_útil_h + manutenção_h)
mão_de_obra  = horas_mão × valor_hora                 (0 por padrão)

custo_unit   = (filamento + energia + desgaste + mão_de_obra) × (1 + falha%)
custo_total  = custo_unit × quantidade + embalagem + frete
preço_sug    = (custo_total × (1 + margem%) + taxa_fixa_canal) / (1 − comissão_canal%)
lucro        = preço_final − custo_total − (preço_final × comissão%) − taxa_fixa
```

- Valores monetários em centavos inteiros, arredondados só na exibição.
- `comissão% ≥ 100%` é inválido e o motor retorna erro de validação.
- Preço final começa igual ao sugerido e pode ser editado. Com isso o lucro e a margem efetiva são recalculados.
- A saída inclui o detalhamento por componente, para a tela "ver detalhamento".

## 6. Leitor de arquivos fatiados

`parseSlicedFile(file) → { horas?, materiais: [{gramas, cor?, tipo?}], impressora?, avisos[] }`

- Formatos: `.gcode` / `.gcode.3mf` / `.3mf` (OrcaSlicer, Flash Studio/Orca-Flashforge, Elegoo Cura) e `.gx` (FlashPrint).
- Lê comentários de cabeçalho e rodapé (tempo estimado, filamento usado por extrusor, nome da impressora) e o `Metadata/slice_info.config` dentro do 3mf.
- Multicolor: gramas por extrusor/slot, incluindo a purga informada pelo fatiador.
- O que não for encontrado fica `undefined` + aviso. A UI destaca esses campos e o usuário completa à mão. **Nunca bloqueia.**
- Arquivos de exemplo reais (fornecidos pelo Pedro) vão para `app/src/parser/__fixtures__/`.

## 7. Fase 1a — Orçamento rápido

### 7.1 Telas
1. **Orçamento rápido** (tela inicial):
   - Arrastar ou escolher arquivo, ou preencher à mão.
   - Campos: impressora (lembra a última usada), materiais (filamento + gramas, "+ cor" para multicolor), tempo, quantidade, canal.
   - Resultado ao vivo: custo, preço sugerido e preço final editável.
   - Bloco **Mercado**: o usuário edita as palavras-chave (pré-preenchidas com a descrição) e toca em "Comparar". O bloco mostra mín/mediana/máx do ML e da Shopee e uma lista de anúncios com link. Um indicador posiciona o preço final em relação à mediana.
   - "Ver detalhamento": componentes do custo + ajuste de falha/margem/mão de obra só para este orçamento.
   - Ações: **Enviar WhatsApp** (texto pronto + link público), **PDF**, **Salvar**.
2. **Orçamentos:** lista com busca e status, para abrir, duplicar ou mudar o status.
3. **Filamentos:** catálogo simples (CRUD, arquivar).
4. **Configurações:** custos, impressoras, canais/taxas e conta.
5. **Link público de orçamento:** PDF público (cabeçalho, cliente, descrição, quantidade, total e validade), aberto no navegador do cliente sem login.

### 7.2 Comparação de mercado
- **Mercado Livre:** API oficial (`/sites/MLB/search`) com app cadastrado no ML. Token guardado como segredo da edge function.
- **Shopee:** tentativa de busca pela edge function. Se vier bloqueio, captcha ou resposta inválida, `status = bloqueado` e a UI mostra o botão **"Ver na Shopee"**, que abre o app/site com a busca já feita (deep link). Nunca derruba o orçamento.
- Estatística: remove outliers (fora de 1,5×IQR) antes de calcular mín/mediana/máx, e mostra quantos anúncios foram considerados.
- Resultado salvo em `market_search`, ligado ao orçamento quando houver.
- Amazon BR e raspagem robusta pelo agente ficam na 1c.

### 7.3 Offline e sincronização
- Cálculo, catálogo e configurações funcionam offline (SQLite local).
- Orçamento salvo offline entra na fila local e sincroniza ao reconectar. Conflito: vence o `atualizado_em` mais recente (usuário único).
- Comparação de mercado, link público e envio pelo WhatsApp com link exigem internet. Offline, o WhatsApp envia só o texto, e os botões que dependem de rede aparecem desabilitados com motivo.

### 7.4 Tratamento de erros
- Arquivo não reconhecido: preenchimento parcial + campos destacados.
- Valores suspeitos (0 g, > 200 h, preço/kg zero, margem negativa): aviso não bloqueante.
- Falha de marketplace: mensagem por fonte, e o orçamento continua utilizável.
- Orçamento com status ≠ rascunho é **congelado** pelo snapshot. Mudanças posteriores de preço de filamento ou configuração não o alteram. "Duplicar" cria um rascunho com valores atuais.

### 7.5 Testes
- **Motor de cálculo:** testes unitários (Vitest) com casos conferidos à mão, incluindo arredondamento, multicolor, comissão e mão de obra.
- **Parser:** testes com fixtures reais de cada fatiador.
- **Market-search:** testes com respostas gravadas (ML ok, Shopee bloqueada, vazio, erro).
- **UI:** Testing Library no fluxo do orçamento rápido.
- **CI (GitHub Actions):** lint + testes a cada push; build de `.apk` e `.exe` em tags.
- **Roteiro manual de release:** instalar `.apk` e `.exe` e gerar e enviar um orçamento de ponta a ponta.

### 7.6 Critério de pronto da 1a
- Do celular, em menos de 1 minuto: escolher gcode → ver preço → comparar com ML → enviar pelo WhatsApp.
- Mesmo fluxo no PC com o `.exe`.
- O orçamento salvo no celular aparece no PC.

## 8. Roadmap

| Fase | Entrega | Depende de |
|---|---|---|
| **1a** | Orçamento rápido, configurações, catálogo de filamentos, WhatsApp/PDF/link, comparação ML + Shopee | — |
| 1b ✅ | Projetos (várias peças, fotos, arquivos, status), visualizador 3D (three.js / React Three Fiber), orçamento promovido a projeto. Spec: `2026-10-14-fase-1b-projetos.md` | 1a |
| 1c ✅ | Agente v1, fila de jobs, STL com fatiamento automático (OrcaSlicer CLI), Amazon BR, raspagem robusta. Spec: `2026-10-14-fase-1c-agente.md` | 1a |
| 2 ✅ | Estoque: rolos, peso restante (pesagem + desconto por peça impressa), locais editáveis com histórico. Spec: `2026-10-14-fase-2-estoque.md` | 1a |
| 2b | Leitura e gravação NFC no formato **TigerTag** pelo Android (campo `tagUid` já reservado no rolo) | 2 |
| 3 ✅ | Hub de impressoras: drivers Moonraker (Neptune) e Flashforge (AD5X), câmeras, comandos, baixa automática de filamento. Spec: `2026-10-14-fase-3-hub-impressoras.md` | 1c, 2 |
| 4 ✅ | IA de monitoramento local no agente (avaliar modelo do Obico), pausa automática, push no Android. Spec: `2026-10-14-fase-4-ia-monitoramento.md` | 3 |

## 9. Fora de escopo (decisões explícitas)
- Resina, calculadora de infill, wiki/tours, comparador de materiais, catálogo amplo de impressoras (lições do Open3DCalc: simplicidade acima de cobertura).
- Multiusuário / produto para terceiros.
- iOS.
- Controle das impressoras e IA na Fase 1.

## 10. Referências
- Open3DCalc (inspiração e o que evitar): https://github.com/ils15/open3dcalc
- API Flashforge não oficial: https://github.com/Parallel-7/flashforge-api-docs
- TigerTag (RFID aberto): https://simplyprint.io/features/filament-management/nfc/tigertag
- Flash Studio / Orca-Flashforge: https://www.flashforge.com/pages/orca-flashforge
