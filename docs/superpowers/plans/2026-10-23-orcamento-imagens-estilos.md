# Imagens por item e estilos de PDF — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada item do orçamento pode ter uma imagem (enviada ou gerada do modelo 3D) que aparece no PDF. O PDF ganha 4 estilos (Placa, Claro, Vitrine, Compacto): o padrão é escolhido nas Config por miniaturas, e cada orçamento pode trocar. Sem imagem, o PDF sai sempre no layout atual.

**Architecture:**
- A imagem vira um JPEG em data URL dentro do item. O modelo 3D é renderizado offscreen com three.js, ou capturado no `ViewerModal` existente.
- Os layouts de PDF são funções puras escritas contra uma interface de desenho, `PdfCanvas`, com dois backends:
  - jsPDF, que gera o PDF;
  - Canvas 2D, que gera as miniaturas das Config.

  Assim a miniatura é o próprio layout desenhado.
- `generateQuotePdf(data, style)` escolhe o layout. Sem imagens, é sempre o layout atual.

**Tech Stack:** React 19 + TS + Vite; three.js / @react-three/fiber (já no projeto); jsPDF; Tailwind v4 com o sistema "Placa PEI" (`DESIGN.md`); Vitest + Testing Library (jsdom, sem WebGL e sem canvas real).

Spec: `docs/superpowers/specs/2026-10-23-orcamento-imagens-estilos.md`. Depende do branch `feat/orcamento-itens` (PR #14): este branch, `feat/orcamento-imagens`, parte dele.

## Global Constraints
- Trabalhe em `app/`. Antes de cada commit, rode `npx vitest run`, `npx oxlint` (zero avisos) e `npx tsc -b`, todos verdes. O "Unhandled Errors" intermitente de WebSocket no teste de impressoras já existia e pode ser ignorado.
- **Sem imagem, o PDF sai sempre no layout atual (Placa com tabela)**, qualquer que seja o estilo. Os testes atuais do PDF continuam passando sem alteração de valores.
- O PDF nunca mostra custo nem lucro.
- Imagem do item: JPEG, no máximo 800 px no lado maior, qualidade 0,8. Recuse arquivos de imagem acima de 15 MB antes da redução.
- Textos em pt-BR e no tom atual. Siga o `DESIGN.md`:
  - sem CAIXA ALTA em rótulos e sem eyebrow;
  - ícones SVG de `app/src/ui/icons.tsx`;
  - primitivas de `app/src/ui/layout.tsx` e `app/src/ui/fields.tsx`;
  - números com a utility `num`.
- Mantenha o espelho de campos antigos do orçamento (compatibilidade com o app 0.2.0) como está.
- Não use `git stash`. Não faça push. Commits pequenos, com a mensagem terminando em `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- TDD: escreva o teste, veja falhar, implemente, veja passar.

---

## File Structure
| Arquivo | Responsabilidade |
|---|---|
| `app/src/domain/types.ts` (modificar) | `ItemImage`, `PdfStyle`; `QuoteItem.image`; `Quote.showImages` e `Quote.pdfStyle`; `CostSettings.pdfStyle`; `SnapshotItem.imageDataUrl` |
| `app/src/quote/form.ts`, `record.ts`, `items.ts` (modificar) | Formulário e registro com imagem, estilo e `showImages`; `keepsPdf`; `effectivePdfStyle` |
| `app/src/quote/itemImage.ts` (novo) | `imageFromUpload`, `renderModelImage`, `modelKindOf` |
| `app/src/viewer/renderModel.ts` (novo) | Renderização offscreen do modelo (three.js) e o enquadramento puro `cameraFor` |
| `app/src/quote/ItemImageField.tsx` (novo) | O campo "Imagem" do item |
| `app/src/viewer/ViewerModal.tsx`, `Scene.tsx` (modificar) | Botão "Usar esta imagem" (captura) |
| `app/src/share/pdfCanvas.ts` (novo) | Interface `PdfCanvas`, `JsPdfCanvas`, `Canvas2dCanvas`, `RecordingCanvas` (para testes) |
| `app/src/share/pdfStyles/{shared,placa,claro,vitrine,compacto}.ts` (novos) | Layouts |
| `app/src/share/pdf.ts` (modificar) | `generateQuotePdf(data, style)` delega aos layouts |
| `app/src/settings/PdfStylePicker.tsx` (novo) e `SettingsScreen.tsx` (modificar) | Grade de miniaturas |
| `app/src/share/pdfSample.ts` (novo) | Orçamento de exemplo, com imagens de exemplo geradas por código, para as miniaturas |

---

### Task 1: Dados — imagem, estilo e `showImages`

**Files:** Modify `app/src/domain/types.ts`, `app/src/quote/items.ts`, `app/src/quote/form.ts`, `app/src/quote/record.ts`; Test `app/src/quote/record.test.ts`, `app/src/quote/items.test.ts`, `app/src/quote/form.test.ts`

**Interfaces — Produces:**
```ts
// types.ts
export type PdfStyle = 'placa' | 'claro' | 'vitrine' | 'compacto'
export interface ItemImage { dataUrl: string; source: 'upload' | 'model' }
// QuoteItem: image?: ItemImage | null
// Quote: showImages?: boolean; pdfStyle?: PdfStyle | null
// CostSettings: pdfStyle?: PdfStyle
// SnapshotItem: imageDataUrl?: string | null
// QuoteSnapshot: showImages?: boolean; pdfStyle?: PdfStyle | null   (congelados)

// form.ts
// ItemForm: image: ItemImage | null
// QuoteForm: showImages: boolean | null   // null = automático (liga se algum item tem imagem)
//            pdfStyle: PdfStyle | null    // null = padrão das Config

// items.ts
export function hasImages(items: { image?: ItemImage | null }[]): boolean
export function showImagesOf(q: { showImages?: boolean | null; items: { image?: ItemImage | null }[] }): boolean
// showImages ?? hasImages(items), e sempre false se não houver imagem
export function effectivePdfStyle(
  q: { pdfStyle?: PdfStyle | null; showImages?: boolean | null; items: { image?: ItemImage | null }[] },
  settings: { pdfStyle?: PdfStyle },
): PdfStyle
// sem imagem visível → 'placa'; senão q.pdfStyle ?? settings.pdfStyle ?? 'placa'
```

Regras:
- `normalizeQuote` mantém `image` dos itens.
- `formFromQuote` e `emptyItem` usam `image: null` por padrão; `emptyForm` usa `showImages: null` e `pdfStyle: null`.
- `buildQuoteRecord` grava `items[].image`, `showImages` (o valor do form, inclusive `null` → omitido) e `pdfStyle`.
- `makeSnapshot` grava `snapshot.items[].imageDataUrl` (ou `null`), `snapshot.showImages = showImagesOf(...)` e `snapshot.pdfStyle = form.pdfStyle`.
- `keepsPdf` passa a devolver `false` também quando mudar:
  - `showImagesOf` (antigo × novo);
  - `pdfStyle` do form × `existing.pdfStyle ?? null`;
  - o `dataUrl` de algum item, na mesma posição (compare as strings; não precisa de hash).

  O estilo padrão das Config pode mudar sem invalidar o link: o PDF salvo continua válido até o orçamento mudar. Documente isso num comentário.
- `duplicateQuote` mantém imagens, `showImages` e `pdfStyle`.

- [ ] **Step 1: Write failing tests**
```ts
// items.test.ts
import { effectivePdfStyle, hasImages, showImagesOf } from './items'
const img = { dataUrl: 'data:image/jpeg;base64,AAA', source: 'upload' as const }
test('showImagesOf e effectivePdfStyle', () => {
  expect(hasImages([{ image: null }, { image: img }])).toBe(true)
  expect(showImagesOf({ items: [{ image: img }] })).toBe(true)
  expect(showImagesOf({ showImages: false, items: [{ image: img }] })).toBe(false)
  expect(showImagesOf({ showImages: true, items: [{ image: null }] })).toBe(false)
  expect(effectivePdfStyle({ pdfStyle: 'vitrine', items: [{ image: null }] }, { pdfStyle: 'claro' })).toBe('placa')
  expect(effectivePdfStyle({ pdfStyle: null, items: [{ image: img }] }, { pdfStyle: 'claro' })).toBe('claro')
  expect(effectivePdfStyle({ pdfStyle: 'vitrine', items: [{ image: img }] }, { pdfStyle: 'claro' })).toBe('vitrine')
  expect(effectivePdfStyle({ items: [{ image: img }] }, {})).toBe('placa')
})
// record.test.ts (use fixtures existentes)
test('grava imagem, estilo e congela a imagem no snapshot', () => { /* form com item.image=img, pdfStyle 'vitrine' → rec.items[0].image, rec.pdfStyle, rec.snapshot.items[0].imageDataUrl === img.dataUrl */ })
test('trocar a imagem, o estilo ou showImages invalida o PDF', () => { /* existing com pdfUrl; muda cada um → pdfUrl null; sem mudança → mantém */ })
// form.test.ts
test('formFromQuote traz imagem, showImages e pdfStyle', () => { /* … */ })
```
- [ ] **Step 2: Run** `npx vitest run src/quote` → FAIL.
- [ ] **Step 3: Implement** as regras.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc -b` e `npx oxlint` → verde.
- [ ] **Step 5: Commit** `feat(app): quote items carry an optional image and the quote a PDF style`

---

### Task 2: Gerar a imagem — upload e modelo 3D

**Files:** Create `app/src/quote/itemImage.ts`, `app/src/viewer/renderModel.ts`; Test `app/src/quote/itemImage.test.ts`, `app/src/viewer/renderModel.test.ts`

**Interfaces — Produces:**
```ts
// itemImage.ts
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024
export class ImageError extends Error {}                  // message em pt-BR para a UI
export async function imageFromUpload(file: File): Promise<ItemImage>
// > MAX_IMAGE_BYTES → ImageError('Imagem grande demais.')
// compressImage(file, 800, 0.8) (de files/media.ts) → data URL → { dataUrl, source: 'upload' }
// falha ao decodificar → ImageError('Não consegui abrir esta imagem.')
export function modelKindOf(name: string): ModelKind | null   // .stl/.3mf/.obj → kind; senão null
export async function imageFromModel(file: File, colorHex: string): Promise<ItemImage>
// lê ArrayBuffer, loadModel(kind, data), renderModelImage(model, colorHex) → { dataUrl, source: 'model' }
// qualquer falha (arquivo inválido, sem WebGL) → ImageError('Não consegui gerar a imagem deste arquivo. Envie uma foto.')

// viewer/renderModel.ts
export function cameraFor(box: { min: [number, number, number]; max: [number, number, number] }, fovDeg = 45):
  { position: [number, number, number]; target: [number, number, number]; up: [0, 0, 1] }
// alvo = centro da caixa; direção (1, -1, 0.9) normalizada (mesma vista 3/4 do Scene: [180,-180,160]);
// distância = raio da esfera envolvente / sin(fov/2) × 1,15 (margem)
export async function renderModelImage(model: LoadedModel, colorHex: string, size = 800): Promise<string>
// WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }), setSize(size, size), fundo #EEF0EC,
// luzes como viewer/Scene.tsx (ambient 0.7 + directional 1.2 em [100,-80,200]),
// aplica MeshStandardMaterial({ color: colorHex }) em todos os Mesh (3MF multicor: usa a cor do item para todos),
// câmera via cameraFor, render, canvas.toDataURL('image/jpeg', 0.8), dispose do renderer/material
```
Verifique o formato real de `LoadedModel` em `viewer/loadModel.ts` e ajuste a assinatura de `renderModelImage` para receber o objeto 3D que ele expõe. Reutilize `viewer/dispose.ts` se servir.

- [ ] **Step 1: Write failing tests**
  - `renderModel.test.ts`: `cameraFor` com uma caixa `[0,0,0]`–`[20,20,20]` → target `[10,10,10]`, position com x maior que o alvo, y menor que o alvo e z maior que o alvo, e distância maior que o raio (~17,3).
  - `itemImage.test.ts`:
    - arquivo de 16 MB → `ImageError('Imagem grande demais.')`;
    - com `vi.mock('../files/media')` (compressImage devolve um Blob JPEG) → `source: 'upload'` e `dataUrl` começando com `data:image/jpeg`;
    - `modelKindOf('peça.STL') === 'stl'` e `modelKindOf('a.png') === null`;
    - `imageFromModel` com `renderModelImage` mockado devolve `source: 'model'`; com o loader lançando erro → `ImageError` com a mensagem da spec.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run src/quote src/viewer`, `npx tsc -b` e `npx oxlint` → verde.
- [ ] **Step 5: Commit** `feat(app): build item images from uploads and 3D models`

---

### Task 3: Campo "Imagem" no item e captura no visualizador

**Files:** Create `app/src/quote/ItemImageField.tsx`, `app/src/quote/ItemImageField.test.tsx`; Modify `app/src/quote/ItemEditor.tsx`, `app/src/quote/QuickQuoteEditor.tsx`, `app/src/viewer/ViewerModal.tsx`, `app/src/viewer/Scene.tsx`, `app/src/ui/icons.tsx` (só se faltar ícone)

**Interfaces:**
- Consumes: `imageFromUpload`, `imageFromModel`, `modelKindOf`, `ImageError` (Task 2); `ItemForm.image`, `QuoteForm.showImages`, `QuoteForm.pdfStyle` (Task 1).
- Produces:
```tsx
export function ItemImageField(props: {
  image: ItemImage | null
  colorHex: string           // cor do 1º filamento do item ('#B8862B' se não houver)
  disabled: boolean          // orçamento congelado
  onChange: (image: ItemImage | null) => void
}): JSX.Element
// ViewerModal ganha a prop opcional onCapture?: (dataUrl: string) => void e, quando presente,
// mostra o botão primário "Usar esta imagem", que captura a cena atual (JPEG 0,8, até 800 px) e chama onCapture.
```
Comportamento:
- **Sem imagem:** botões secundários "Enviar foto" (input `accept="image/*"`, com `capture="environment"` só no celular, ou seja, viewport menor que 768 px) e "Gerar do modelo" (input `accept=".stl,.3mf,.obj"`). Enquanto processa, mostra "Gerando imagem…" e desativa os botões.
- **Com imagem:** miniatura de 96 px (raio 8, borda zinc-300/zinc-700), com "Trocar", "Remover" e "Ajustar ângulo". Este último só aparece quando `source === 'model'` e o arquivo 3D da última geração está em memória, guardado no state do componente (não persiste).
- **"Ajustar ângulo":** abre o `ViewerModal` com o arquivo e `onCapture`. A captura vira `{ dataUrl, source: 'model' }`.
- **Erro (`ImageError`):** a mensagem em `text-red-700 dark:text-red-400`, ligada por `aria-describedby`.
- **Onde fica:** no `ItemEditor`, abaixo dos filamentos. No modo de 1 item, na seção Filamento, logo abaixo do `MaterialsEditor`.
- **Ajustes deste orçamento:**
  - Switch "Mostrar imagens no PDF" (checkbox estilizado), que só aparece se algum item tiver imagem. O valor é `form.showImages ?? true`, e marcar ou desmarcar grava `true` ou `false`.
  - Select "Estilo do PDF" com as opções "Padrão ({nome do estilo das Config})", "Placa", "Claro", "Vitrine" e "Compacto". `null` significa Padrão.
  - Embaixo, a dica "Sem imagens, o PDF sai no estilo Placa." quando nenhum item tem imagem.
- **Orçamento congelado:** campo desativado; a miniatura vem de `snapshot.items[].imageDataUrl`.

- [ ] **Step 1: Write failing tests** (mock `./itemImage`):
  - "Enviar foto" com um File → `onChange` com `source: 'upload'`;
  - "Gerar do modelo" → `onChange` com `source: 'model'` e aparece "Ajustar ângulo";
  - "Remover" → `onChange(null)`;
  - `ImageError` mostra a mensagem;
  - `disabled` desativa tudo;
  - no `QuickQuoteEditor`: com imagem no item 1, aparece "Mostrar imagens no PDF" marcado, e escolher "Vitrine" grava `pdfStyle`;
  - `ViewerModal` com `onCapture` mostra "Usar esta imagem" (teste de componente com a captura mockada).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run`, `npx tsc -b` e `npx oxlint` → verde.
- [ ] **Step 5: Commit** `feat(app): item image field with upload, model render and angle capture`

---

### Task 4: Interface de desenho `PdfCanvas` e o layout atual migrado

**Files:** Create `app/src/share/pdfCanvas.ts`, `app/src/share/pdfStyles/shared.ts`, `app/src/share/pdfStyles/placa.ts`, `app/src/share/pdfCanvas.test.ts`; Modify `app/src/share/pdf.ts`

**Interfaces — Produces:**
```ts
// pdfCanvas.ts — unidades em mm, origem no topo-esquerdo, página A4 (210 × 297)
export interface TextOpts { size: number; bold?: boolean; color: string; align?: 'left' | 'right' | 'center'; maxWidth?: number; lineHeight?: number }
export interface PdfCanvas {
  readonly width: number            // 210
  readonly height: number           // 297
  rect(x: number, y: number, w: number, h: number, fill: string): void
  line(x1: number, y1: number, x2: number, y2: number, color: string, width?: number): void
  /** Desenha e devolve a altura usada (mm). Quebra em maxWidth. */
  text(s: string, x: number, y: number, o: TextOpts): number
  textWidth(s: string, o: Pick<TextOpts, 'size' | 'bold'>): number
  /** Imagem JPEG/PNG (data URL) encaixada (contain) na caixa. */
  image(dataUrl: string, x: number, y: number, w: number, h: number): void
  newPage(): void
}
export class JsPdfCanvas implements PdfCanvas { constructor(); blob(): Blob }        // usa jsPDF + helvetica
export class Canvas2dCanvas implements PdfCanvas { constructor(ctx: CanvasRenderingContext2D, scale: number) } // px por mm; só 1ª página
export class RecordingCanvas implements PdfCanvas { calls: { op: string; args: unknown[] }[]; pages: number; texts(): string[] }

// pdfStyles/shared.ts — dados e partes comuns
export interface PdfItem { name: string; quantity: number; unitPriceCents: number; subtotalCents: number; imageDataUrl: string | null }
export interface PdfData { headerName: string; headerContact: string; customer: string; description: string; items: PdfItem[]; finalPriceCents: number; validityDays: number; createdAt: string; showImages: boolean }
export const COLORS = { grafite: '#20262C', chapa: '#EEF0EC', dourado: '#E0B04F', douradoEscuro: '#B8862B', mesa: '#9C7428', cinza: '#59616A', cinzaClaro: '#A9B1B8', filete: '#C9CEC8' }
export function money(cents: number): string          // formatBRL com espaço normal no lugar do NBSP
export function validUntil(createdAt: string, days: number): string   // DD/MM/AAAA
export function drawLayersMark(doc: PdfCanvas, x: number, y: number, scale: number): void
export function drawFooter(doc: PdfCanvas, data: PdfData): void

// pdfStyles/placa.ts
export function layoutPlaca(doc: PdfCanvas, data: PdfData): void
// sem imagens (ou showImages false): EXATAMENTE o layout atual de pdf.ts (1 item: linhas Descrição/Quantidade; vários: tabela)
// com imagens: cards por item (imagem ~50 mm à esquerda, textos à direita) — este caminho entra na Task 5

// pdf.ts
export function generateQuotePdf(data: PdfData, style: PdfStyle = 'placa'): Blob   // por ora sempre layoutPlaca
```
- `PdfData` passa a viver em `pdfStyles/shared.ts`; `pdf.ts` o reexporta.
- `quoteService.ts` monta `items[].imageDataUrl` (do snapshot) e `showImages` (de `snapshot.showImages`, com fallback `showImagesOf`), e passa `effectivePdfStyle(...)` como estilo.

- [ ] **Step 1: Write failing tests:**
  - `pdfCanvas.test.ts`: `RecordingCanvas` grava as operações;
  - `layoutPlaca` num `RecordingCanvas` com 2 itens sem imagem desenha "Item", "Qtd.", "Unitário", "Subtotal", os nomes e o total, e nenhuma chamada `image`;
  - os testes atuais de `pdf.test.ts` passam sem mudança de valores (só ajuste a forma do `PdfData`, se precisar).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement**, migrando o desenho atual de `pdf.ts` para `layoutPlaca` com o `PdfCanvas`. O PDF gerado deve continuar com o mesmo conteúdo.
- [ ] **Step 4: Run** `npx vitest run src/share src/quote`, `npx tsc -b` e `npx oxlint` → verde. Gere um PDF de exemplo sem imagens (teste temporário, apagado depois) em `C:\Users\PEDROA~1\AppData\Local\Temp\claude\C--Users-Pedro-Augusto-printhub--claude-worktrees-verify-site-computer-e2b98a\b577485c-b4fc-47e7-b51e-2a395f748f0e\scratchpad\placa-sem-imagem.pdf`, para o orquestrador comparar com o atual.
- [ ] **Step 5: Commit** `refactor(app): PDF layouts draw through a PdfCanvas interface`

---

### Task 5: Os 4 estilos com imagens

**Files:** Create `app/src/share/pdfStyles/claro.ts`, `vitrine.ts`, `compacto.ts` (+ testes); Modify `placa.ts` (caminho com imagens), `pdf.ts` (escolha do estilo)

**Interfaces — Produces:** `layoutClaro`, `layoutVitrine` e `layoutCompacto`, todas `(doc: PdfCanvas, data: PdfData) => void`. `generateQuotePdf(data, style)`: se `!data.showImages || nenhum item com imagem` → `layoutPlaca`; senão o layout do estilo.

Composições (detalhes na spec, seção "Os 4 estilos"):
- **Placa com imagens:** card por item, de altura máxima 56 mm, com a imagem 50 × 50 mm (contain, fundo `chapa`) à esquerda. À direita: nome (bold, 12 pt, quebra), "Quantidade N", "Unitário R$ X" e "Subtotal R$ Y" (bold). Filete entre os cards. Item sem imagem: card só com texto.
- **Claro:** sem faixas escuras. Nome no topo em grafite, 18 pt bold, com o contato embaixo em cinza e um filete dourado de 0,6 mm. Cards como os do Placa. O total em 20 pt bold, alinhado à direita, com um filete acima.
- **Vitrine:** cabeçalho do Claro. Cada item tem a imagem na largura útil (170 mm), com no máximo 90 mm de altura (contain), e o texto embaixo em uma linha de nome e uma de "N × R$ unit · subtotal R$". Item sem imagem: só texto.
- **Compacto:** faixa grafite de 22 mm com a marca e o nome. Tabela com as colunas miniatura (15 × 15 mm), Item, Qtd., Unitário e Subtotal, linhas de 18 mm e o cabeçalho repetido a cada página. A faixa do total é igual à do Placa, mais baixa.
- **Todos:**
  - paginação sem cortar card ou linha (se o próximo bloco não couber acima de 262 mm, chame `newPage()`);
  - rodapé em todas as páginas (`drawFooter`);
  - cliente omitido se vazio;
  - linha "Pedido" se houver descrição;
  - nenhum texto "Custo" ou "Lucro".

- [ ] **Step 1: Write failing tests**, para cada estilo, com `RecordingCanvas`:
  - com 2 itens com imagem: 2 chamadas `image` (Compacto: 2 miniaturas), os nomes, os subtotais e o total formatados;
  - com 8 itens com imagem (Vitrine): `pages > 1`, sem nenhuma imagem passando de y + h > 262;
  - `generateQuotePdf` com `style: 'vitrine'` e nenhum item com imagem cai no Placa (confira pela ausência de `image` e pela presença da tabela);
  - PDF real (`JsPdfCanvas`): o texto extraído contém os nomes e o total em cada estilo.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run src/share`, `npx tsc -b` e `npx oxlint` → verde. Gere 4 PDFs de exemplo, um por estilo, com 3 itens, todos com imagem (use as imagens de `pdfSample.ts` da Task 6; se ainda não existir, crie aqui), em `...\scratchpad\estilo-{nome}.pdf` (mesmo diretório da Task 4), para revisão visual do orquestrador.
- [ ] **Step 5: Commit** `feat(app): four PDF styles for quotes with images`

---

### Task 6: Escolha do estilo nas Config, com miniaturas

**Files:** Create `app/src/share/pdfSample.ts`, `app/src/settings/PdfStylePicker.tsx`, `app/src/settings/PdfStylePicker.test.tsx`; Modify `app/src/settings/SettingsScreen.tsx`

**Interfaces — Produces:**
```ts
// pdfSample.ts
export function samplePdfData(): PdfData
// "PrintHub 3D", cliente "Marina Souza", 2 itens ("Suporte de headset" 1×, "Pé da mesa" 4×),
// com imagens de exemplo desenhadas por código num canvas (formas simples nas cores do mundo)
// ou embutidas como data URL pequena; showImages true
export const PDF_STYLES: { id: PdfStyle; name: string; hint: string }[]
// [{placa,'Placa','Faixa grafite e cards'},{claro,'Claro','Branco e leve'},{vitrine,'Vitrine','Foto grande por item'},{compacto,'Compacto','Tabela com miniaturas'}]

// PdfStylePicker.tsx
export function PdfStylePicker(props: { value: PdfStyle; onChange: (s: PdfStyle) => void }): JSX.Element
// grade de 4 botões (2 colunas no celular, 4 no desktop); cada um tem um <canvas> 150 px de largura (proporção A4)
// desenhado com Canvas2dCanvas + o layout do estilo (só a 1ª página) e o nome/dica embaixo; aria-pressed;
// selecionado: contorno dourado 2px + "Padrão"; texto abaixo da grade: "Orçamentos sem imagem usam sempre o estilo Placa."
```
- Em `SettingsScreen`, na seção dos dados do orçamento (perto de "Nome no orçamento"), entra o título "Estilo do PDF" e o `PdfStylePicker`. Ele salva `settings.pdfStyle` com o mesmo mecanismo de salvamento da seção, ou imediatamente via `repo.settings.save`, como os outros campos da tela fazem. O padrão é `'placa'`.
- No jsdom não há canvas 2D. Use guarda: se `getContext('2d')` for nulo, não desenhe, e o botão continua funcional.

- [ ] **Step 1: Write failing tests:**
  - renderiza 4 botões com os nomes;
  - o atual tem `aria-pressed="true"`;
  - clicar em "Vitrine" chama `onChange('vitrine')`;
  - na `SettingsScreen` (padrão dos testes existentes), escolher um estilo grava `pdfStyle` nas settings.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npx vitest run`, `npx tsc -b` e `npx oxlint` → verde.
- [ ] **Step 5: Commit** `feat(app): choose the default PDF style in settings with live thumbnails`

---

### Task 7: Verificação final

- [ ] **Step 1:** Em `app/`, rode `npx vitest run`, `npx oxlint`, `npx tsc -b` e `npm run build`, todos verdes.
- [ ] **Step 2:** Revise o diff contra a spec, seção por seção, e liste o que faltar.
- [ ] **Step 3:** Reporte ao orquestrador: arquivos alterados, testes novos e desvios, com o motivo.
