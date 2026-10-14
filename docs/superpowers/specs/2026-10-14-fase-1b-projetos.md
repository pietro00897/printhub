# PrintHub — Fase 1b: Projetos e visualizador 3D

- **Data:** 2026-10-14
- **Status:** Decisões do Pedro tomadas (estrutura, arquivos, formatos, status). Defaults técnicos abaixo.
- **Base:** `2026-10-13-printhub-design.md` (arquitetura geral) e a Fase 1a já entregue.

## 1. Objetivo

Acompanhar um trabalho de impressão do orçamento aprovado até a entrega:
várias peças com custo próprio, arquivos 3D e fotos, status do projeto e de cada peça,
e um visualizador 3D para STL, 3MF, OBJ e G-code (trajetória por camada).

## 2. Decisões

| Tema | Decisão |
|---|---|
| Estrutura | **Peças com custo próprio.** Cada peça tem impressora, filamentos (gramas), horas, quantidade e status. O projeto soma as peças e adiciona mão de obra, embalagem e frete. |
| Arquivos | **Só no aparelho.** O conteúdo (STL, 3MF, OBJ, G-code, fotos) fica no IndexedDB do aparelho onde foi anexado. A nuvem sincroniza só o nome, o tipo, o tamanho, uma miniatura pequena e o aparelho de origem. No outro aparelho, o arquivo aparece como "está em outro aparelho". |
| Visualizador | STL, 3MF, OBJ e G-code. No G-code, um slider de camadas. |
| Status | **Fixos.** Projeto: Aprovado → Na fila → Imprimindo → Acabamento → Pronto → Entregue, mais Cancelado. Peça: A imprimir / Impressa / Falhou. |

## 3. Modelo de dados

Um novo kind sincronizável, `projects`, usa a tabela genérica `records`. Não precisa de migration.
As peças e as referências de arquivo vão embutidas no projeto, como os materiais no orçamento.

```ts
type ProjectStatus = 'approved' | 'queued' | 'printing' | 'finishing' | 'ready' | 'delivered' | 'cancelled'
type PartStatus = 'todo' | 'printed' | 'failed'

interface Part {
  id: string
  name: string
  printerId: string
  printHours: number
  quantity: number
  reprints: number                    // cópias extras por falha (entram no custo)
  materials: QuoteMaterial[]          // [{ filamentId, grams }] por unidade
  status: PartStatus
  fileIds: string[]                   // FileRef.id ligados à peça
}

interface FileRef {
  id: string
  name: string
  kind: 'stl' | '3mf' | 'obj' | 'gcode' | 'photo' | 'other'
  sizeBytes: number
  thumbDataUrl: string | null         // JPEG ≤ 256 px, ~15 KB
  deviceId: string                    // aparelho que guarda o conteúdo
  partId: string | null
  createdAt: string
}

interface Project extends Syncable {
  name: string
  customer: string
  quoteId: string | null
  status: ProjectStatus
  channelId: string
  laborHours: number                  // do projeto inteiro, sem multiplicar por quantidade
  packagingCents: number
  shippingCents: number
  overrides: QuoteOverrides
  finalPriceCents: number | null      // preço combinado com o cliente
  dueDate: string | null              // AAAA-MM-DD
  notes: string
  parts: Part[]
  files: FileRef[]
  snapshot: ProjectSnapshot | null    // gravado ao virar Entregue/Cancelado
  createdAt: string
}
```

Tabela local **não sincronizada** `localFiles`:
`{ id, projectId, blob: Blob, mime, createdAt }`. Ela fica fora de `KINDS`, então o sync a ignora.
O `deviceId` é gerado uma vez e guardado em `meta` (`key: 'deviceId'`).

## 4. Cálculo

Função pura `calculateProject(input) → ProjectBreakdown`, que reaproveita a lógica de `calculateQuote`:

```
por peça:  filamento_i + energia_i + desgaste_i     (fórmulas da 1a, com a impressora da peça)
           custo_peça = (filamento + energia + desgaste) × (1 + falha%) × (quantidade + reprints)
mão_obra   = horas_mão × valor_hora × (1 + falha%)
custo_total = Σ custo_peça + mão_obra + embalagem + frete
preço_sug  = (custo_total × (1 + margem%) + taxa_fixa) / (1 − comissão%)
lucro      = preço_final − custo_total − comissão − taxa_fixa
```

- A saída traz o detalhamento por peça (filamento, energia, desgaste e custo), mais o total.
- **Reimpressões:** cada peça tem `reprints` (padrão 0). O custo da peça usa `quantidade + reprints`,
  para o que falhou entrar no custo real. Ao marcar uma peça como "Falhou", o app oferece "+1 reimpressão".
- `comissão ≥ 100%` → `CalcError`, como na 1a.
- **Congelamento:** enquanto o projeto não está Entregue nem Cancelado, o custo é calculado ao vivo
  com o catálogo atual. Ao entrar em Entregue ou Cancelado, grava-se `snapshot` (breakdown, nomes e preços por kg),
  e a tela passa a mostrar o snapshot. Voltar o status apaga o snapshot.

## 5. Orçamento → projeto

- No orçamento com status **Aprovado**, aparece o botão **"Criar projeto"**.
- Ele cria um projeto com: nome = descrição, cliente, canal, mão de obra, embalagem, frete, overrides,
  preço final = preço final do orçamento, e **uma peça** com a impressora, as horas, a quantidade e os materiais do orçamento.
  O `quoteId` aponta para o orçamento.
- Se já existe um projeto para aquele orçamento, o botão vira **"Abrir projeto"**.

## 6. Arquivos e fotos

- **Anexar:** `<input type="file">` (no Android abre o seletor, e `accept="image/*"` oferece a câmera).
  Vale para o projeto inteiro ou para uma peça.
- **Fotos:** comprimidas no app para JPEG com lado maior ≤ 1600 px antes de guardar. Miniatura de 256 px.
- **Modelos 3D:** a miniatura é capturada do visualizador na primeira abertura (canvas → JPEG 256 px) e gravada no `FileRef`.
- **G-code/3MF fatiado anexado a uma peça:** ao anexar, oferece "Preencher a peça com este arquivo"
  (reusa `parseSlicedFile` da 1a para horas e gramas).
- **Remover** um arquivo apaga o `FileRef` e o blob local. **Excluir** o projeto apaga os blobs locais dele.
- **Espaço:** o app pede `navigator.storage.persist()` uma vez e mostra o uso (`navigator.storage.estimate()`) na tela do projeto.
- **Baixar/compartilhar:** botão "Abrir/Salvar" exporta o blob (download no PC; no Android, o compartilhamento do sistema, se disponível; senão, download).

## 7. Visualizador 3D

- **three.js + @react-three/fiber + @react-three/drei.** O código fica num chunk carregado sob demanda (`React.lazy`),
  para não pesar na abertura do app.
- **STL/OBJ/3MF:** loaders do `three/examples/jsm` (`STLLoader`, `OBJLoader`, `3MFLoader`).
  O modelo é centralizado e apoiado na mesa (z = 0), com uma grade de 256 mm, `OrbitControls`, luz ambiente + direcional e um botão "Enquadrar".
  O 3MF mantém as cores por objeto, quando existem.
- **G-code:** parser próprio (`parseToolpath`) roda num **Web Worker** e devolve, por camada, os segmentos de extrusão
  (`Float32Array`) e as alturas Z. A tela desenha `LineSegments` e um slider "Camada N de M" (mais "só esta camada").
  Os movimentos sem extrusão ficam ocultos. Arquivo acima de 2 milhões de segmentos é amostrado (1 em k), com um aviso.
- **Erros:** um arquivo inválido mostra uma mensagem na tela do visualizador e nunca derruba o projeto.
- **WebGL ausente:** o visualizador mostra "Este aparelho não suporta visualização 3D".

## 8. Telas

1. **Projetos** (aba nova na navegação): lista com busca (nome/cliente), filtro por status, prazo e progresso (peças impressas/total).
   O botão "Novo projeto" cria um projeto vazio.
2. **Projeto:**
   - Cabeçalho: nome, cliente, status (select), prazo e notas.
   - **Peças:** lista com nome, impressora, horas, gramas, quantidade, status (select) e custo.
     "Adicionar peça" e "Editar" usam um formulário com o `MaterialsEditor` da 1a e o leitor de arquivo.
   - **Arquivos e fotos:** grade de miniaturas. Tocar abre o visualizador (modelos/G-code) ou a foto ampliada.
     "Em outro aparelho" aparece esmaecido, sem abrir.
   - **Resumo:** custo total, preço sugerido, preço combinado (editável), lucro e margem efetiva, mais o detalhamento por peça.
   - Ações: "Abrir orçamento de origem" (se houver) e "Excluir projeto" (com confirmação).
3. **Orçamento:** o botão "Criar projeto" / "Abrir projeto" (seção 5).

## 9. Testes

- `calculateProject`: casos conferidos à mão (várias peças, impressoras diferentes, peça com falha, mão de obra, comissão).
- `parseToolpath`: G-code sintético (camadas, G0/G1, E absoluto/relativo `M82/M83`, `G92 E0`, retração) e amostragem.
- Loaders: STL binário/ASCII e OBJ gerados no teste e um 3MF mínimo montado com fflate; conferir a contagem de vértices e o bounding box.
- Repo/arquivos: salvar/remover blob, excluir projeto apaga blobs, `FileRef` de outro aparelho.
- Compressão de foto: a função de dimensionamento (cálculo do tamanho alvo) é pura e testada. O canvas fica mockado.
- UI (Testing Library): criar projeto a partir de orçamento aprovado, adicionar/editar peça, mudar status, congelamento ao entregar, anexar arquivo.
  O visualizador fica mockado no jsdom (sem WebGL).

## 10. Fora da 1b

- Upload de arquivos para a nuvem e compartilhamento com o cliente.
- Fatiamento de STL (1c), estoque e baixa de filamento (2), envio para impressora (3).
- PDF/WhatsApp de projeto. O orçamento da 1a continua sendo o documento para o cliente.

## 11. Critério de pronto da 1b

- Orçamento aprovado → "Criar projeto" → adicionar uma segunda peça a partir de um G-code → ver custo total e lucro.
- Abrir STL, 3MF, OBJ e G-code no visualizador do PC e do celular. O G-code tem slider de camadas.
- Tirar uma foto pelo celular e vê-la na lista. No PC, a miniatura aparece como "em outro aparelho".
- Mudar status até Entregue → valores congelados.
