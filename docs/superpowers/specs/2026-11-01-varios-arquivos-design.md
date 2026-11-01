# Enviar vários arquivos de uma vez (etapa 2)

Data: 2026-11-01. Aprovado pelo Pedro em conversa. Cartão MA1 do quadro. Depende de "Orçamento com vários itens" (`2026-10-23-orcamento-itens.md`, PR #14).

## Objetivo
No orçamento, o Pedro escolhe **vários arquivos de uma vez**: fatiados (`.gcode`, `.gco`, `.gx`, `.3mf` fatiado) e modelos crus (`.stl`, `.obj`, `.3mf` sem fatiamento).
- Os fatiados preenchem peso e tempo **exatos**, como hoje.
- Os crus recebem uma **estimativa na hora**, pelo volume da malha, e podem ser **fatiados no agente** para trocar a estimativa pelo valor exato.
- A cada importação, o Pedro escolhe se os arquivos viram **itens separados** ou **um item só**.

## Fora do escopo
- Fatiar vários arquivos juntos "na mesma mesa" (etapa 3, cartão MA2).
- Guardar o arquivo 3D no orçamento. Ele fica só na memória da tela.
- Estimar tempo por geometria (camadas, perímetros). O tempo vem do peso.

## Fluxo

### 1. Escolher
- O botão de arquivo do orçamento (em `QuickQuoteEditor` e `ItemEditor`) passa a aceitar **vários arquivos** (`multiple`) com `accept=".gcode,.gco,.gx,.3mf,.stl,.obj"`.
- No PC, também dá para **arrastar** os arquivos para a área do orçamento.
- **Um único arquivo fatiado** mantém o comportamento atual ("Preencher com o arquivo fatiado" no item em edição), sem abrir a janela.
- **Dois arquivos ou mais**, ou um modelo cru, abrem a janela de revisão.

### 2. Revisar (janela "Importar arquivos")
Uma linha por arquivo, com:
- **nome:** o nome do arquivo sem extensão, editável;
- **quantidade:** número de 1 em diante, padrão 1;
- **filamento/cor:** um select. O padrão é o filamento casado pelo arquivo fatiado (`matchFilament`), senão o filamento padrão do orçamento. Um arquivo fatiado com várias cores mostra os filamentos casados e não deixa trocar aqui;
- **peso e tempo:**
  - fatiado: valores exatos;
  - cru: valores com o selo **"estimado"**;
- **estado:** "Lendo…", pronto, estimado ou erro. O erro de leitura diz "Não consegui ler este arquivo." e a linha não entra no orçamento;
- **remover linha.**

No topo da janela há a escolha **"Itens separados"** ou **"Um item só"**, sem padrão salvo. Abre sempre em "Itens separados". Com "Um item só", aparece o campo **"Nome do item"**, com padrão no título do orçamento ou no nome do primeiro arquivo.

Os botões são **"Adicionar ao orçamento"** e **"Cancelar"**. "Adicionar" fica desativado enquanto alguma linha está "Lendo…" e quando não sobra nenhuma linha válida.

### 3. Adicionar
- **Itens separados:** cada linha vira um item (`QuoteItem`), com:
  - o nome da linha;
  - a impressora padrão do orçamento;
  - `printHours` igual ao tempo da linha;
  - `quantity` igual à quantidade da linha;
  - `materials` com os gramas por unidade.

  O preço é o sugerido.
- **Um item só:** um item com o nome escolhido e `quantity` 1:
  - os `materials` somam os gramas **por filamento**, como gramas da linha × quantidade da linha;
  - `printHours` é a soma de tempo da linha × quantidade da linha.
- **Orçamento vazio:** se o orçamento tem 1 item sem nada preenchido (sem nome, 0 h e 0 g), os arquivos ocupam esse item primeiro.
- O item que veio de alguma linha estimada leva `estimated: true`.

## Estimativa dos modelos crus

### Peso
- O volume é calculado pela malha (soma dos volumes com sinal dos tetraedros de cada triângulo com a origem), em cm³ (unidade do arquivo em mm).
- `gramas = volume × densidade × preenchimento efetivo`, arredondado para 1 g.
- **Densidade pelo `type` do filamento escolhido** (sem diferenciar maiúsculas; um tipo que começa com o nome conta, como "PLA+" ou "PLA Silk" para PLA):

  | Tipo | g/cm³ |
  |---|---|
  | PLA | 1,24 |
  | PETG | 1,27 |
  | ABS | 1,04 |
  | ASA | 1,07 |
  | TPU | 1,21 |
  | Outros | 1,24 |

  Trocar o filamento de uma linha estimada recalcula o peso.
- **Preenchimento efetivo:** `CostSettings.estimateFillPercent`, um único número de 5 a 100 nas Config ("Preenchimento efetivo da estimativa"), com padrão **40%**. O texto de ajuda diz: "Inclui paredes e preenchimento. Calibre comparando com peças que você já fatiou."

### Tempo
- `horas = gramas ÷ velocidade da impressora`.
- A velocidade é `PrinterProfile.gramsPerHour`, um campo novo em cada impressora ("Velocidade média (g/h)") com padrão **15**.

### Casos-limite
- Um volume menor ou igual a 0, ou que não é um número (malha aberta ou corrompida), põe na linha "Não deu para estimar — informe o peso" e entra com 0 g e 0 h, ainda marcada como estimada.
- Um `.3mf` que o parser marca como `not-sliced` é tratado como modelo cru.

## Selo "estimado" e "Fatiar no agente"
- `QuoteItem.estimated?: boolean`. Registros antigos não têm o campo, e isso vale como `false`.
- No item com `estimated`, o selo **"estimado"** aparece junto do tempo e dos filamentos.
- O selo sai quando:
  - o Pedro edita o tempo ou os gramas de algum filamento do item;
  - ou o agente devolve um fatiamento aplicado no item.
- **"Fatiar no agente":**
  - fica na linha da janela e no item estimado;
  - só aparece quando o arquivo 3D ainda está na memória da tela e o item tem **um** arquivo de origem;
  - usa o fluxo de fatiamento que já existe (`createSliceJob` e `watchJob`) e aplica o resultado com `applyParsedSlice` no item.
- Num item "um só" feito de vários arquivos, o botão não aparece. Fatiar o conjunto junto é a etapa 3.
- O selo não aparece no PDF nem no WhatsApp.
- Num orçamento enviado (congelado), o selo aparece e o botão fica desativado.

## Dados
- `QuoteItem.estimated?: boolean`.
- `PrinterProfile.gramsPerHour?: number`, onde ausente vale 15.
- `CostSettings.estimateFillPercent?: number`, onde ausente vale 40.
- O espelho de campos antigos (app 0.2.0) não muda; `estimated` é ignorado por ele.
- `normalizeQuote`, `buildQuoteRecord`, `duplicateQuote` e `projectFromQuote` mantêm ou ignoram `estimated` sem quebrar.

## Arquitetura
Unidades novas, cada uma testável sozinha:
- `app/src/viewer/meshVolume.ts`: `meshVolumeCm3(object: Object3D): number`. Percorre as geometrias (com e sem índice) aplicando a matriz do mundo.
- `app/src/quote/estimate.ts`: `densityFor(type)`, `estimateFromVolume({ volumeCm3, density, fillPercent, gramsPerHour })` que devolve `{ grams, hours }`, e as constantes padrão.
- `app/src/quote/importFiles.ts`: `readImportFiles(files, ctx)` lê em paralelo e devolve as `ImportRow[]` (`{ id, file, name, quantity, kind: 'sliced' | 'model' | 'error', parsed?, volumeCm3?, materials, hours, estimated, message? }`). Reaproveita `parseSlicedFile`, `loadModel` e `matchFilament`.
- `app/src/quote/mergeImport.ts`: `rowsToItems(rows, mode, ctx)` e `applyImport(form, rows, mode, name, ctx)` (com a regra do orçamento vazio). Função pura sobre `QuoteForm`.
- `app/src/quote/ImportFilesDialog.tsx`: a janela de revisão.
- O arquivo 3D de cada item estimado fica num mapa em memória no editor (`itemId → File`), como o arquivo do "Ajustar ângulo".

## Tela
O plano visual da janela, do selo e dos campos novos nas Config e na impressora vem do `ux-ui` antes do código, para celular, tablet e PC. Ele segue o `DESIGN.md` (grafite e dourado PEI, Archivo, sem caixa alta, ícones de `ui/icons.tsx` e primitivas de `ui/layout.tsx`). Depois da implementação, o `ux-ui` valida com prints e o `qa-senior` valida a entrega antes do PR.

## Testes (TDD)
- **`meshVolumeCm3`:**
  - um cubo de 20 mm dá 8 cm³ (com e sem índice, e com o objeto transladado);
  - uma malha aberta dá um valor inválido, tratado como erro.
- **`estimate`:**
  - densidade por tipo, incluindo "PLA+" e um tipo desconhecido;
  - gramas e horas com os padrões;
  - arredondamento.
- **`readImportFiles`:**
  - 3 arquivos (um gcode, um STL e um corrompido) dão uma linha sliced, uma model estimada e uma error;
  - um 3mf `not-sliced` vira model.
- **`mergeImport`:**
  - separados geram N itens;
  - um só soma por filamento × quantidade;
  - o orçamento vazio é ocupado primeiro;
  - `estimated` se propaga.
- **Janela:**
  - escolher 3 arquivos mostra 3 linhas;
  - alternar o modo mostra o "Nome do item";
  - trocar o filamento recalcula o peso estimado;
  - remover uma linha;
  - "Adicionar" fica desativado enquanto lê.
- **Item:**
  - o selo aparece com `estimated`;
  - editar o tempo ou os gramas tira o selo;
  - o resultado do agente tira o selo.
- **Regressão:** um único arquivo fatiado continua preenchendo o item como hoje, e os testes atuais passam.
- **Config e impressora:** os campos novos salvam, e os ausentes usam os padrões.
