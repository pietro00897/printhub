# Enviar vários arquivos de uma vez (MA1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No orçamento, o Pedro escolhe (ou arrasta) vários arquivos de uma vez; os fatiados trazem peso e tempo exatos, os modelos crus (`.stl`, `.obj`, `.3mf` sem fatiamento) recebem uma estimativa pelo volume da malha com o selo "estimado", e o Pedro decide se viram itens separados ou um item só.

**Architecture:**
- Funções puras e testáveis sozinhas: `meshVolumeCm3` (volume da malha), `estimate.ts` (densidade, gramas e horas), `readImportFiles` (arquivo vira `ImportRow`) e `mergeImport` (linhas viram `ItemForm` dentro do `QuoteForm`).
- Uma janela modal acessível (`ui/Modal.tsx`, feita à mão porque o jsdom não tem `showModal`) hospeda a revisão (`ImportFilesDialog`). O `QuickQuoteEditor` guarda o `File` de cada item estimado num mapa em memória (`itemId -> File`).
- "Fatiar no agente" usa `createSliceJob` + `watchJob` por um hook (`useSliceJobs`) dono do editor. A chave do job é o id da linha; como o item criado herda o id da linha, o resultado do agente chega ao item mesmo se a janela já fechou.

**Tech Stack:** React 19 + TypeScript + Vite; three.js (já no projeto); Tailwind v4 com o sistema "Placa PEI" (`DESIGN.md`); Dexie; Vitest + Testing Library (jsdom, sem WebGL, sem canvas).

Spec: `docs/superpowers/specs/2026-11-01-varios-arquivos-design.md`. Plano visual e decisões do Pedro: `docs/superpowers/specs/2026-11-01-varios-arquivos-ux.md` (selo âmbar; "Fatiar no agente" na janela NÃO bloqueia "Adicionar"; soltar arquivos na coluna do formulário inteira).

## Global Constraints

- Trabalhe em `app/`. Antes de cada commit rode, dentro de `app/`: `npx vitest run`, `npx oxlint` (zero avisos) e `npx tsc -b`, todos verdes. O "Unhandled Errors" intermitente de WebSocket no teste de impressoras já existia e pode ser ignorado. Comandos `git` rodam na raiz do repositório (os caminhos dos `git add` abaixo partem da raiz).
- TDD: escreva o teste, veja falhar, implemente, veja passar.
- Todo texto de tela em pt-BR, com os textos exatos da spec e do plano UX. Código em inglês.
- Siga o `DESIGN.md`: grafite e dourado PEI, fonte Archivo, sem CAIXA ALTA em rótulos e sem eyebrow, ícones SVG só de `app/src/ui/icons.tsx`, primitivas de `app/src/ui/layout.tsx` e `app/src/ui/fields.tsx`, números com a utility `num`, sem sombra (Flat Ground Rule).
- O selo "estimado" é âmbar, pelos tokens do tema: `<Chip tone="warn">estimado</Chip>` (`app/src/ui/tones.ts`). Nada de cor solta.
- Alvos de toque novos com no mínimo 44 px (`min-h-11`, `size-11`).
- Densidade por tipo de filamento (g/cm³), sem diferenciar maiúsculas, tipo que começa com o nome conta ("PLA+", "PLA Silk"): PLA 1,24; PETG 1,27; ABS 1,04; ASA 1,07; TPU 1,21; outros 1,24.
- Preenchimento efetivo: `CostSettings.estimateFillPercent`, de 5 a 100, padrão 40. Velocidade: `PrinterProfile.gramsPerHour`, padrão 15 g/h. `gramas = volume × densidade × preenchimento`, arredondado para 1 g; `horas = gramas ÷ velocidade`.
- O arquivo 3D não é guardado no orçamento (fica só na memória da tela). O selo não aparece no PDF nem no WhatsApp. Orçamento congelado mostra o selo e desativa tudo (o `fieldset disabled` já faz isso).
- Mantenha o espelho de campos antigos do orçamento (app 0.2.0) como está: `estimated` é ignorado por ele.
- Nunca use `git stash`. Nunca toque em `app/.env.local`. Não faça push. Commits pequenos, com a mensagem terminando em `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

## File Structure

| Arquivo | Responsabilidade |
|---|---|
| `app/src/domain/types.ts` (modificar) | `QuoteItem.estimated?`, `PrinterProfile.gramsPerHour?`, `CostSettings.estimateFillPercent?` |
| `app/src/viewer/meshVolume.ts` (novo) | `meshVolumeCm3(object)` |
| `app/src/quote/estimate.ts` (novo) | `densityFor`, `estimateFromVolume`, `fillPercentOf`, `gramsPerHourOf` e as constantes padrão |
| `app/src/quote/form.ts`, `record.ts` (modificar) | `ItemForm.estimated`; `withEstimateCleared`; `applyParsedSlice` limpa o selo; `buildQuoteRecord` grava `estimated` |
| `app/src/parser/parseSlicedFile.ts` (modificar) | Exporta `readBytes` |
| `app/src/quote/importFiles.ts` (novo) | `ImportRow`, `readImportFile(s)`, `rowFromParsed`, `reestimateRow`, `importSummary`, `IMPORT_ACCEPT` |
| `app/src/quote/testFixtures.ts` (novo) | Arquivos de exemplo só para testes (STL tetraédrico, gcode) |
| `app/src/quote/mergeImport.ts` (novo) | `rowsToItems`, `applyImport` |
| `app/src/ui/Modal.tsx` (novo) | Janela modal acessível (foco preso, Esc, devolve o foco) |
| `app/src/quote/ImportFilesDialog.tsx` (novo) | A janela "Importar arquivos" |
| `app/src/quote/useSliceJobs.ts`, `SliceControl.tsx` (novos) | Jobs de fatiamento por chave e o controle "Fatiar no agente" |
| `app/src/quote/QuickQuoteEditor.tsx`, `ItemEditor.tsx` (modificar) | Entradas (vários arquivos, arrastar, "Importar arquivos"), selo, fatiar |
| `app/src/ui/DurationInput.tsx`, `fields.tsx` (modificar) | `estimated` no tempo; `help`/`error`/`id` no `NumberInput` |
| `app/src/settings/SettingsScreen.tsx` (modificar) | Campos "Preenchimento efetivo da estimativa (%)" e "Velocidade média (g/h)" |

Ordem: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8. A tarefa 7 é independente das 4 a 6 (só usa as constantes da 1).

---

### Task 1: Dados, estimativa e volume da malha

**Files:**
- Modify: `app/src/domain/types.ts`, `app/src/quote/form.ts`, `app/src/quote/record.ts`
- Create: `app/src/viewer/meshVolume.ts`, `app/src/quote/estimate.ts`
- Test: `app/src/viewer/meshVolume.test.ts`, `app/src/quote/estimate.test.ts`, `app/src/quote/form.test.ts`, `app/src/quote/record.test.ts`

**Interfaces:**
- Produces:
```ts
// types.ts
// QuoteItem: estimated?: boolean            (ausente = false)
// PrinterProfile: gramsPerHour?: number     (ausente = 15)
// CostSettings: estimateFillPercent?: number (ausente = 40)

// form.ts
// ItemForm: estimated: boolean   (emptyItem → false; formFromQuote → item.estimated ?? false)

// meshVolume.ts
export function meshVolumeCm3(object: Object3D): number   // mm³ / 1000, com sinal; NaN/<=0 = inválido

// estimate.ts
export const DEFAULT_FILL_PERCENT = 40
export const DEFAULT_GRAMS_PER_HOUR = 15
export function densityFor(type: string | undefined): number
export function estimateFromVolume(a: { volumeCm3: number; density: number; fillPercent: number; gramsPerHour: number }): { grams: number; hours: number }
export function fillPercentOf(s: { estimateFillPercent?: number }): number
export function gramsPerHourOf(p: { gramsPerHour?: number } | undefined): number
```

- [ ] **Step 1: Escrever os testes que falham**

`app/src/viewer/meshVolume.test.ts`:
```ts
import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three'
import { expect, test } from 'vitest'
import { meshVolumeCm3 } from './meshVolume'

test('cubo de 20 mm tem 8 cm³ (com índice)', () => {
  expect(meshVolumeCm3(new Mesh(new BoxGeometry(20, 20, 20)))).toBeCloseTo(8, 3)
})

test('cubo de 20 mm tem 8 cm³ (sem índice)', () => {
  expect(meshVolumeCm3(new Mesh(new BoxGeometry(20, 20, 20).toNonIndexed()))).toBeCloseTo(8, 3)
})

test('deslocar o objeto não muda o volume', () => {
  const mesh = new Mesh(new BoxGeometry(20, 20, 20))
  mesh.position.set(50, 60, 70)
  const group = new Group()
  group.add(mesh)
  group.scale.set(2, 2, 2) // matriz do mundo conta: 8 × 2³
  expect(meshVolumeCm3(group)).toBeCloseTo(64, 3)
})

test('malha aberta (um triângulo solto) não dá volume utilizável', () => {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 10, 0, 0, 0, 10, 0], 3))
  const v = meshVolumeCm3(new Mesh(g))
  expect(Number.isFinite(v) && v > 0).toBe(false)
})
```

`app/src/quote/estimate.test.ts`:
```ts
import { expect, test } from 'vitest'
import { DEFAULT_FILL_PERCENT, DEFAULT_GRAMS_PER_HOUR, densityFor, estimateFromVolume, fillPercentOf, gramsPerHourOf } from './estimate'

test('densidade por tipo, com prefixo e sem diferenciar maiúsculas', () => {
  expect(densityFor('PLA')).toBe(1.24)
  expect(densityFor('pla+')).toBe(1.24)
  expect(densityFor('PLA Silk')).toBe(1.24)
  expect(densityFor('PETG')).toBe(1.27)
  expect(densityFor('ABS')).toBe(1.04)
  expect(densityFor('ASA')).toBe(1.07)
  expect(densityFor('TPU 95A')).toBe(1.21)
  expect(densityFor('Nylon')).toBe(1.24)
  expect(densityFor(undefined)).toBe(1.24)
})

test('gramas e horas com os padrões, arredondando para 1 g', () => {
  // 8 cm³ × 1,24 × 40% = 3,968 → 4 g; 4 g ÷ 15 g/h
  const r = estimateFromVolume({ volumeCm3: 8, density: 1.24, fillPercent: DEFAULT_FILL_PERCENT, gramsPerHour: DEFAULT_GRAMS_PER_HOUR })
  expect(r.grams).toBe(4)
  expect(r.hours).toBeCloseTo(4 / 15, 6)
  // 1000 cm³ → 496 g → 33,07 h
  const big = estimateFromVolume({ volumeCm3: 1000, density: 1.24, fillPercent: 40, gramsPerHour: 15 })
  expect(big.grams).toBe(496)
  expect(big.hours).toBeCloseTo(496 / 15, 6)
})

test('padrões quando o campo está ausente ou inválido', () => {
  expect(fillPercentOf({})).toBe(40)
  expect(fillPercentOf({ estimateFillPercent: 55 })).toBe(55)
  expect(gramsPerHourOf(undefined)).toBe(15)
  expect(gramsPerHourOf({})).toBe(15)
  expect(gramsPerHourOf({ gramsPerHour: 0 })).toBe(15)
  expect(gramsPerHourOf({ gramsPerHour: 22 })).toBe(22)
})
```

Acrescente em `app/src/quote/form.test.ts` (use os fixtures `ctx` do arquivo):
```ts
test('estimated nasce falso e volta do orçamento gravado', () => {
  expect(emptyItem(ctx).estimated).toBe(false)
  const q: Quote = {
    id: 'q1', customer: '', description: '', channelId: 'c', packagingCents: 0, shippingCents: 0, overrides: {},
    items: [{ id: 'i1', name: 'A', printerId: 'p', printHours: 1, laborHours: 0, quantity: 1, materials: [], unitPriceCents: null, estimated: true }],
    status: 'draft', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false, snapshot: null,
  }
  expect(formFromQuote(q).items[0].estimated).toBe(true)
})
```
(importe `type Quote` de `../domain/types` se o arquivo ainda não importar.) Em `app/src/quote/record.test.ts`:
```ts
test('grava estimated só quando verdadeiro', () => {
  const form = { ...emptyForm(ctx), items: [{ ...item1, estimated: true }, { ...emptyItem(ctx), hoursText: '1h' }] }
  const rec = buildQuoteRecord(form, ctx, calc(form))
  expect(rec.items?.[0].estimated).toBe(true)
  expect(rec.items?.[1].estimated).toBeUndefined()
})
```
(`calc(form)` = o mesmo auxiliar que os outros testes do arquivo usam para obter o `QuoteItemsBreakdown`; reaproveite-o. Se o nome for outro, use o existente.)

- [ ] **Step 2: Rodar e ver falhar**

Run (em `app/`): `npx vitest run src/viewer/meshVolume.test.ts src/quote/estimate.test.ts src/quote/form.test.ts src/quote/record.test.ts`
Expected: FAIL (módulos `meshVolume`/`estimate` não existem; `estimated` indefinido).

- [ ] **Step 3: Implementar**

`app/src/domain/types.ts`: em `QuoteItem` acrescente `estimated?: boolean` (comentário: peso e tempo vêm da estimativa por volume; ausente = false). Em `PrinterProfile` acrescente `gramsPerHour?: number` (média de g/h para estimar tempo; ausente = 15). Em `CostSettings` acrescente `estimateFillPercent?: number` (preenchimento efetivo da estimativa, 5 a 100; ausente = 40).

`app/src/quote/form.ts`: em `ItemForm` acrescente `estimated: boolean`; em `emptyItem` acrescente `estimated: false`; em `formFromQuote` acrescente `estimated: item.estimated ?? false` no objeto do item.

`app/src/quote/record.ts`: em `buildQuoteRecord`, no objeto de cada item, depois de `image: it.image,` acrescente `...(it.estimated && { estimated: true }),`.

`app/src/viewer/meshVolume.ts`:
```ts
import { Mesh, Vector3, type BufferGeometry, type Object3D } from 'three'

/**
 * Volume da malha em cm³ (arquivo em mm): soma dos volumes com sinal dos tetraedros de cada
 * triângulo com a origem, já com a matriz do mundo aplicada. Malha aberta ou corrompida dá 0, negativo
 * ou NaN: quem chama trata como "não deu para estimar".
 */
export function meshVolumeCm3(object: Object3D): number {
  object.updateMatrixWorld(true)
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const cross = new Vector3()
  let mm3 = 0
  object.traverse((child) => {
    if (!(child instanceof Mesh)) return
    const geometry = child.geometry as BufferGeometry
    const position = geometry.getAttribute('position')
    if (!position) return
    const index = geometry.index
    const count = index ? index.count : position.count
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = index ? index.getX(i) : i
      const ib = index ? index.getX(i + 1) : i + 1
      const ic = index ? index.getX(i + 2) : i + 2
      a.fromBufferAttribute(position, ia).applyMatrix4(child.matrixWorld)
      b.fromBufferAttribute(position, ib).applyMatrix4(child.matrixWorld)
      c.fromBufferAttribute(position, ic).applyMatrix4(child.matrixWorld)
      cross.copy(b).cross(c)
      mm3 += a.dot(cross) / 6
    }
  })
  return mm3 / 1000
}
```

`app/src/quote/estimate.ts`:
```ts
export const DEFAULT_FILL_PERCENT = 40
export const DEFAULT_GRAMS_PER_HOUR = 15
const DEFAULT_DENSITY = 1.24

const DENSITIES: [string, number][] = [
  ['pla', 1.24],
  ['petg', 1.27],
  ['abs', 1.04],
  ['asa', 1.07],
  ['tpu', 1.21],
]

/** g/cm³ pelo tipo do filamento; "PLA+" e "PLA Silk" contam como PLA. */
export function densityFor(type: string | undefined): number {
  const t = (type ?? '').trim().toLowerCase()
  return DENSITIES.find(([name]) => t.startsWith(name))?.[1] ?? DEFAULT_DENSITY
}

export function estimateFromVolume(a: { volumeCm3: number; density: number; fillPercent: number; gramsPerHour: number }): { grams: number; hours: number } {
  const grams = Math.round(a.volumeCm3 * a.density * (a.fillPercent / 100))
  return { grams, hours: grams / a.gramsPerHour }
}

export const fillPercentOf = (s: { estimateFillPercent?: number }): number => s.estimateFillPercent ?? DEFAULT_FILL_PERCENT

export const gramsPerHourOf = (p: { gramsPerHour?: number } | undefined): number =>
  p?.gramsPerHour && p.gramsPerHour > 0 ? p.gramsPerHour : DEFAULT_GRAMS_PER_HOUR
```

- [ ] **Step 4: Rodar e ver passar**

Run (em `app/`): `npx vitest run`, `npx tsc -b`, `npx oxlint`
Expected: tudo verde. Se o `tsc` acusar literais de `ItemForm` sem `estimated` em testes antigos, acrescente `estimated: false` neles.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/types.ts app/src/quote app/src/viewer/meshVolume.ts app/src/viewer/meshVolume.test.ts
git commit -m "feat(quote): estimated flag, estimate helpers and mesh volume (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Ler os arquivos (`readImportFiles`)

**Files:**
- Modify: `app/src/parser/parseSlicedFile.ts` (exportar `readBytes`)
- Create: `app/src/quote/importFiles.ts`, `app/src/quote/testFixtures.ts`
- Test: `app/src/quote/importFiles.test.ts`, `app/src/quote/importFiles.3mf.test.ts`

**Interfaces:**
- Consumes: `meshVolumeCm3`, `densityFor`, `estimateFromVolume`, `fillPercentOf`, `gramsPerHourOf` (Task 1); `parseSlicedFile`, `loadModel`, `matchFilament`, `QuoteContext`.
- Produces:
```ts
export const IMPORT_ACCEPT = '.gcode,.gco,.gx,.3mf,.stl,.obj'
export interface ImportRow {
  id: string; file: File; name: string; quantity: number
  kind: 'sliced' | 'model' | 'error'
  parsed?: ParsedSlice; volumeCm3?: number
  materials: QuoteMaterial[]   // gramas por unidade
  hours: number                // por unidade
  estimated: boolean
  message?: string
}
export function readImportFile(file: File, ctx: QuoteContext, id?: string): Promise<ImportRow>
export function readImportFiles(files: File[], ctx: QuoteContext): Promise<ImportRow[]>
export function rowFromParsed(row: ImportRow, parsed: ParsedSlice, ctx: QuoteContext): ImportRow   // vira 'sliced', exato
export function reestimateRow(row: ImportRow, filamentId: string, ctx: QuoteContext): ImportRow     // troca o filamento; recalcula se for 'model'
export function importSummary(rows: ImportRow[]): string
```
(`testFixtures.ts` exporta `TETRA_STL`, `GCODE_2H_50G`, `tetraFile(name?)`, `gcodeFile(name?)`.)

- [ ] **Step 1: Escrever os testes que falham**

`app/src/quote/testFixtures.ts` (só para testes):
```ts
/** Tetraedro de aresta 100 mm com faces para fora: 1.000.000 / 6 mm³ = 166,67 cm³. */
export const TETRA_STL = `solid tetra
facet normal 0 0 -1
outer loop
vertex 0 0 0
vertex 0 100 0
vertex 100 0 0
endloop
endfacet
facet normal -1 0 0
outer loop
vertex 0 0 0
vertex 0 0 100
vertex 0 100 0
endloop
endfacet
facet normal 0 -1 0
outer loop
vertex 0 0 0
vertex 100 0 0
vertex 0 0 100
endloop
endfacet
facet normal 1 1 1
outer loop
vertex 100 0 0
vertex 0 100 0
vertex 0 0 100
endloop
endfacet
endsolid tetra
`
export const GCODE_2H_50G = '; total estimated time: 2h 0m 0s\n; filament used [g] = 50\n'
export const tetraFile = (name = 'tetra.stl') => new File([TETRA_STL], name)
export const gcodeFile = (name = 'peca.gcode') => new File([GCODE_2H_50G], name)
```

`app/src/quote/importFiles.test.ts`:
```ts
import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'
import { importSummary, readImportFile, readImportFiles, reestimateRow, rowFromParsed } from './importFiles'
import { gcodeFile, tetraFile } from './testFixtures'

const abs = { ...SEED_FILAMENTS[0], id: 'abs', type: 'ABS', colorName: 'Branco' }
const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: [...SEED_FILAMENTS, abs], settings: SEED_SETTINGS }

test('um gcode, um STL e um arquivo corrompido', async () => {
  const rows = await readImportFiles([gcodeFile(), tetraFile(), new File(['lixo'], 'ruim.gcode')], ctx)
  expect(rows.map((r) => r.kind)).toEqual(['sliced', 'model', 'error'])
  const [sliced, model, bad] = rows
  expect(sliced).toMatchObject({ name: 'peca', hours: 2, estimated: false, quantity: 1 })
  expect(sliced.materials).toEqual([{ filamentId: 'seed-filament-pla', grams: 50 }])
  expect(model.name).toBe('tetra')
  expect(model.estimated).toBe(true)
  expect(model.volumeCm3).toBeCloseTo(166.667, 2)
  // 166,67 cm³ × 1,24 × 40% = 82,7 → 83 g; ÷ 15 g/h
  expect(model.materials).toEqual([{ filamentId: 'seed-filament-pla', grams: 83 }])
  expect(model.hours).toBeCloseTo(83 / 15, 6)
  expect(bad).toMatchObject({ kind: 'error', message: 'Não consegui ler este arquivo.', estimated: false })
})

test('STL corrompido e tipo não aceito viram erro', async () => {
  const stl = await readImportFile(new File(['lixo'], 'ruim.stl'), ctx)
  expect(stl).toMatchObject({ kind: 'error', message: 'Não consegui ler este arquivo.' })
  const txt = await readImportFile(new File(['x'], 'nota.txt'), ctx)
  expect(txt).toMatchObject({ kind: 'error', message: 'Este tipo de arquivo não é aceito.' })
})

test('trocar o filamento de uma linha estimada recalcula o peso', async () => {
  const model = await readImportFile(tetraFile(), ctx)
  const asAbs = reestimateRow(model, 'abs', ctx)
  // 166,67 × 1,04 × 40% = 69,3 → 69 g
  expect(asAbs.materials).toEqual([{ filamentId: 'abs', grams: 69 }])
  expect(asAbs.hours).toBeCloseTo(69 / 15, 6)
})

test('trocar o filamento de um fatiado não mexe nos gramas', async () => {
  const sliced = await readImportFile(gcodeFile(), ctx)
  expect(reestimateRow(sliced, 'abs', ctx).materials).toEqual([{ filamentId: 'abs', grams: 50 }])
})

test('modelo sem volume utilizável entra com 0 g e 0 h, ainda estimado', async () => {
  const open = `solid t
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 10 0 0
vertex 0 10 0
endloop
endfacet
endsolid t
`
  const row = await readImportFile(new File([open], 'aberta.stl'), ctx)
  expect(row).toMatchObject({ kind: 'model', estimated: true, hours: 0, message: 'Não deu para estimar — informe o peso.' })
  expect(row.materials[0].grams).toBe(0)
})

test('rowFromParsed troca a estimativa pelo valor exato', async () => {
  const model = await readImportFile(tetraFile(), ctx)
  const exact = rowFromParsed(model, { hours: 3, materials: [{ grams: 42 }], warnings: [] }, ctx)
  expect(exact).toMatchObject({ kind: 'sliced', estimated: false, hours: 3, message: undefined })
  expect(exact.materials).toEqual([{ filamentId: 'seed-filament-pla', grams: 42 }])
})

test('resumo da leitura', async () => {
  const rows = await readImportFiles([gcodeFile(), tetraFile(), new File(['lixo'], 'ruim.gcode')], ctx)
  expect(importSummary(rows)).toBe('3 arquivos lidos: 1 estimado, 1 com erro. O com erro não entra.')
  expect(importSummary([rows[0]])).toBe('1 arquivo lido.')
  expect(importSummary([rows[2]])).toBe('Nenhum arquivo pode entrar no orçamento. Remova os com erro ou escolha outros.')
})
```

`app/src/quote/importFiles.3mf.test.ts` (3MF não fatiado vira modelo; o `loadModel` é trocado por um cubo de 100 mm porque o jsdom não monta um 3MF real):
```ts
import { strToU8, zipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'

vi.mock('../viewer/loadModel', async () => {
  const three = await import('three')
  return {
    loadModel: () => ({ object: new three.Mesh(new three.BoxGeometry(100, 100, 100)), triangles: 12, size: [100, 100, 100] }),
  }
})
import { readImportFile } from './importFiles'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('3mf sem fatiamento é tratado como modelo cru', async () => {
  const zip = zipSync({ '3D/3dmodel.model': strToU8('<model/>') })
  const row = await readImportFile(new File([zip as BlobPart], 'modelo.3mf'), ctx)
  expect(row).toMatchObject({ kind: 'model', estimated: true, name: 'modelo' })
  // 1000 cm³ × 1,24 × 40% = 496 g
  expect(row.materials[0].grams).toBe(496)
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run (em `app/`): `npx vitest run src/quote/importFiles`
Expected: FAIL (`importFiles` não existe).

- [ ] **Step 3: Implementar**

`app/src/parser/parseSlicedFile.ts`: troque `function readBytes` por `export function readBytes`.

`app/src/quote/importFiles.ts`:
```ts
import { newId } from '../domain/ids'
import type { QuoteMaterial } from '../domain/types'
import { readBytes, parseSlicedFile } from '../parser/parseSlicedFile'
import type { ParsedSlice } from '../parser/types'
import { loadModel, type ModelKind } from '../viewer/loadModel'
import { meshVolumeCm3 } from '../viewer/meshVolume'
import { densityFor, estimateFromVolume, fillPercentOf, gramsPerHourOf } from './estimate'
import { matchFilament, type QuoteContext } from './form'

export const IMPORT_ACCEPT = '.gcode,.gco,.gx,.3mf,.stl,.obj'

const READ_ERROR = 'Não consegui ler este arquivo.'
const UNSUPPORTED = 'Este tipo de arquivo não é aceito.'
const NO_ESTIMATE = 'Não deu para estimar — informe o peso.'

export interface ImportRow {
  id: string
  file: File
  name: string
  quantity: number
  kind: 'sliced' | 'model' | 'error'
  parsed?: ParsedSlice
  volumeCm3?: number
  /** Gramas por unidade. */
  materials: QuoteMaterial[]
  /** Horas por unidade. */
  hours: number
  estimated: boolean
  message?: string
}

const baseName = (name: string) => name.replace(/(\.gcode)?\.(gcode|gco|gx|3mf|stl|obj)$/i, '')
const defaultFilamentId = (ctx: QuoteContext) => ctx.filaments.find((f) => !f.archived)?.id ?? ''

function estimateModel(volumeCm3: number | undefined, filamentId: string, ctx: QuoteContext): { grams: number; hours: number; message?: string } {
  if (typeof volumeCm3 !== 'number' || !Number.isFinite(volumeCm3) || volumeCm3 <= 0) return { grams: 0, hours: 0, message: NO_ESTIMATE }
  const filament = ctx.filaments.find((f) => f.id === filamentId)
  return estimateFromVolume({
    volumeCm3,
    density: densityFor(filament?.type),
    fillPercent: fillPercentOf(ctx.settings),
    gramsPerHour: gramsPerHourOf(ctx.printers[0]),
  })
}

/** A linha vira "sliced" com os valores exatos do arquivo fatiado (ou do agente). */
export function rowFromParsed(row: ImportRow, parsed: ParsedSlice, ctx: QuoteContext): ImportRow {
  const fallback = defaultFilamentId(ctx)
  const materials = parsed.materials
    .filter((m) => (m.grams ?? 0) > 0)
    .map((m) => ({ filamentId: matchFilament(m, ctx.filaments)?.id ?? fallback, grams: m.grams! }))
  return {
    ...row,
    kind: 'sliced',
    parsed,
    materials: materials.length ? materials : [{ filamentId: fallback, grams: 0 }],
    hours: parsed.hours ?? 0,
    estimated: false,
    message: undefined,
  }
}

/** Troca o filamento da linha; no modelo cru, recalcula peso e tempo pela densidade nova. */
export function reestimateRow(row: ImportRow, filamentId: string, ctx: QuoteContext): ImportRow {
  if (row.kind === 'model') {
    const est = estimateModel(row.volumeCm3, filamentId, ctx)
    return { ...row, materials: [{ filamentId, grams: est.grams }], hours: est.hours, message: est.message }
  }
  if (row.materials.length === 1) return { ...row, materials: [{ ...row.materials[0], filamentId }] }
  return row
}

async function readModel(row: ImportRow, kind: ModelKind, ctx: QuoteContext): Promise<ImportRow> {
  const loaded = loadModel(kind, await readBytes(row.file))
  const volumeCm3 = meshVolumeCm3(loaded.object)
  const filamentId = defaultFilamentId(ctx)
  const est = estimateModel(volumeCm3, filamentId, ctx)
  return { ...row, kind: 'model', volumeCm3, materials: [{ filamentId, grams: est.grams }], hours: est.hours, estimated: true, message: est.message }
}

export async function readImportFile(file: File, ctx: QuoteContext, id: string = newId()): Promise<ImportRow> {
  const base: ImportRow = { id, file, name: baseName(file.name), quantity: 1, kind: 'error', materials: [], hours: 0, estimated: false }
  const fail = (message: string): ImportRow => ({ ...base, message })
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? ''
  try {
    if (ext === 'stl' || ext === 'obj') return await readModel(base, ext, ctx)
    if (['gcode', 'gco', 'gx', '3mf'].includes(ext)) {
      const parsed = await parseSlicedFile(file)
      if (parsed.warnings.includes('not-sliced')) return await readModel(base, '3mf', ctx)
      if (parsed.warnings.includes('corrupt-file') || parsed.warnings.includes('unsupported-format')) return fail(READ_ERROR)
      // Nem tempo nem peso: não é um fatiamento que dê para usar.
      if (parsed.hours === undefined && !parsed.materials.some((m) => (m.grams ?? 0) > 0)) return fail(READ_ERROR)
      return rowFromParsed(base, parsed, ctx)
    }
    return fail(UNSUPPORTED)
  } catch {
    return fail(READ_ERROR)
  }
}

export const readImportFiles = (files: File[], ctx: QuoteContext): Promise<ImportRow[]> =>
  Promise.all(files.map((f) => readImportFile(f, ctx)))

/** Texto do rodapé (região de status) quando todas as linhas já foram lidas. */
export function importSummary(rows: ImportRow[]): string {
  const total = rows.length
  if (!total) return ''
  const errors = rows.filter((r) => r.kind === 'error').length
  if (errors === total) return 'Nenhum arquivo pode entrar no orçamento. Remova os com erro ou escolha outros.'
  const estimated = rows.filter((r) => r.estimated).length
  const parts: string[] = []
  if (estimated) parts.push(`${estimated} estimado${estimated > 1 ? 's' : ''}`)
  if (errors) parts.push(`${errors} com erro`)
  const head = `${total} ${total === 1 ? 'arquivo lido' : 'arquivos lidos'}`
  const tail = errors ? ` ${errors === 1 ? 'O com erro não entra.' : 'Os com erro não entram.'}` : ''
  return parts.length ? `${head}: ${parts.join(', ')}.${tail}` : `${head}.`
}
```

- [ ] **Step 4: Rodar e ver passar**

Run (em `app/`): `npx vitest run`, `npx tsc -b`, `npx oxlint`
Expected: verde. Se o `ruim.stl` não cair no `catch` (o `STLLoader` pode devolver geometria vazia), o `loadModel` já lança "Arquivo 3D inválido" com 0 triângulos; o teste continua valendo.

- [ ] **Step 5: Commit**

```bash
git add app/src/parser/parseSlicedFile.ts app/src/quote/importFiles.ts app/src/quote/importFiles.test.ts app/src/quote/importFiles.3mf.test.ts app/src/quote/testFixtures.ts
git commit -m "feat(quote): read several files into import rows with estimates (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Juntar as linhas ao orçamento (`mergeImport`)

**Files:**
- Create: `app/src/quote/mergeImport.ts`
- Test: `app/src/quote/mergeImport.test.ts`

**Interfaces:**
- Consumes: `ImportRow` (Task 2), `emptyItem`, `QuoteForm`, `ItemForm`, `QuoteContext`, `formatHours`, `parseHoursInput`.
- Produces:
```ts
export type ImportMode = 'separate' | 'single'
export function rowsToItems(rows: ImportRow[], mode: ImportMode, name: string, ctx: QuoteContext): ItemForm[]
export function applyImport(form: QuoteForm, rows: ImportRow[], mode: ImportMode, name: string, ctx: QuoteContext): { form: QuoteForm; firstItemId: string | null }
```
Regras: linhas `error` nunca entram. Em "separate" (ou com uma linha só) o `id` do item é o `id` da linha (a Tarefa 6 depende disso). Em "single": um item, `quantity` 1, gramas somados por filamento (gramas da linha × quantidade da linha), `printHours` = soma de horas × quantidade, `estimated` se alguma linha for estimada, nome = `name.trim()` ou o nome da primeira linha válida.

- [ ] **Step 1: Escrever os testes que falham**

`app/src/quote/mergeImport.test.ts`:
```ts
import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import { emptyForm, type QuoteContext } from './form'
import type { ImportRow } from './importFiles'
import { applyImport, rowsToItems } from './mergeImport'

const PLA = 'seed-filament-pla'
const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const file = new File(['x'], 'a.stl')
const row = (p: Partial<ImportRow> & { id: string }): ImportRow => ({
  file, name: p.id, quantity: 1, kind: 'sliced', materials: [{ filamentId: PLA, grams: 10 }], hours: 1, estimated: false, ...p,
})

test('separados: um item por linha, com nome, horas, quantidade e gramas por unidade', () => {
  const items = rowsToItems([row({ id: 'a', name: 'Vaso', hours: 2.5, quantity: 3 }), row({ id: 'b', name: 'Tampa', kind: 'model', estimated: true })], 'separate', '', ctx)
  expect(items).toHaveLength(2)
  expect(items[0]).toMatchObject({ id: 'a', name: 'Vaso', hoursText: '2h30', quantity: 3, estimated: false, printerId: SEED_PRINTERS[0].id, unitPriceCents: null })
  expect(items[0].materials).toEqual([{ filamentId: PLA, grams: 10 }])
  expect(items[1].estimated).toBe(true)
})

test('linhas com erro não entram', () => {
  const items = rowsToItems([row({ id: 'a' }), row({ id: 'b', kind: 'error', materials: [], hours: 0 })], 'separate', '', ctx)
  expect(items.map((i) => i.id)).toEqual(['a'])
})

test('um item só: soma por filamento × quantidade e horas × quantidade', () => {
  const abs = 'abs'
  const rows = [
    row({ id: 'a', quantity: 2, hours: 1, materials: [{ filamentId: PLA, grams: 10 }] }),
    row({ id: 'b', quantity: 1, hours: 0.5, estimated: true, kind: 'model', materials: [{ filamentId: PLA, grams: 5 }, { filamentId: abs, grams: 7 }] }),
  ]
  const [item, ...rest] = rowsToItems(rows, 'single', 'Kit', ctx)
  expect(rest).toHaveLength(0)
  expect(item).toMatchObject({ name: 'Kit', quantity: 1, hoursText: '2h30', estimated: true })
  expect(item.materials).toEqual([{ filamentId: PLA, grams: 25 }, { filamentId: abs, grams: 7 }])
})

test('um item só sem nome usa o nome da primeira linha', () => {
  const [item] = rowsToItems([row({ id: 'a', name: 'Vaso' }), row({ id: 'b', name: 'Tampa' })], 'single', '  ', ctx)
  expect(item.name).toBe('Vaso')
})

test('orçamento vazio é ocupado primeiro; com 1 item o nome vira a descrição', () => {
  const form = emptyForm(ctx)
  const { form: next, firstItemId } = applyImport(form, [row({ id: 'a', name: 'Vaso' })], 'separate', '', ctx)
  expect(next.items.map((i) => i.id)).toEqual(['a'])
  expect(next.description).toBe('Vaso')
  expect(firstItemId).toBe('a')
})

test('orçamento vazio com 3 arquivos separados fica com 3 itens', () => {
  const { form: next } = applyImport(emptyForm(ctx), [row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' })], 'separate', '', ctx)
  expect(next.items.map((i) => i.id)).toEqual(['a', 'b', 'c'])
})

test('orçamento já preenchido recebe os itens no fim e preserva o que existe', () => {
  const base = emptyForm(ctx)
  const filled = { ...base, description: 'Vaso', items: [{ ...base.items[0], hoursText: '1h' }] }
  const { form: next, firstItemId } = applyImport(filled, [row({ id: 'a', name: 'Tampa' })], 'separate', '', ctx)
  expect(next.items).toHaveLength(2)
  expect(next.items[0].name).toBe('Vaso') // a descrição vira o nome do primeiro bloco
  expect(next.items[1].id).toBe('a')
  expect(firstItemId).toBe('a')
})

test('sem linhas válidas o formulário não muda', () => {
  const form = emptyForm(ctx)
  const { form: next, firstItemId } = applyImport(form, [row({ id: 'a', kind: 'error' })], 'separate', '', ctx)
  expect(next).toBe(form)
  expect(firstItemId).toBeNull()
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run (em `app/`): `npx vitest run src/quote/mergeImport.test.ts`
Expected: FAIL (módulo não existe).

- [ ] **Step 3: Implementar**

`app/src/quote/mergeImport.ts`:
```ts
import { formatHours, parseHoursInput } from '../domain/duration'
import { emptyItem, type ItemForm, type QuoteContext, type QuoteForm } from './form'
import type { ImportRow } from './importFiles'

export type ImportMode = 'separate' | 'single'

const isValid = (r: ImportRow) => r.kind !== 'error'
const hoursText = (h: number) => (h > 0 ? formatHours(h) : '')

export function rowsToItems(rows: ImportRow[], mode: ImportMode, name: string, ctx: QuoteContext): ItemForm[] {
  const valid = rows.filter(isValid)
  if (!valid.length) return []
  if (mode === 'separate' || valid.length === 1) {
    return valid.map((r) => ({
      ...emptyItem(ctx),
      id: r.id, // a Tarefa 6 depende disto: o fatiamento da linha segue para o item
      name: r.name,
      hoursText: hoursText(r.hours),
      quantity: r.quantity,
      materials: r.materials.map((m) => ({ ...m })),
      estimated: r.estimated,
    }))
  }
  const grams = new Map<string, number>()
  let hours = 0
  for (const r of valid) {
    hours += r.hours * r.quantity
    for (const m of r.materials) grams.set(m.filamentId, (grams.get(m.filamentId) ?? 0) + m.grams * r.quantity)
  }
  return [{
    ...emptyItem(ctx),
    name: name.trim() || valid[0].name,
    hoursText: hoursText(hours),
    quantity: 1,
    materials: [...grams].map(([filamentId, g]) => ({ filamentId, grams: g })),
    estimated: valid.some((r) => r.estimated),
  }]
}

const isBlankItem = (it: ItemForm) =>
  !it.name.trim() && !parseHoursInput(it.hoursText) && it.materials.every((m) => m.grams <= 0) && !it.image

export function applyImport(
  form: QuoteForm,
  rows: ImportRow[],
  mode: ImportMode,
  name: string,
  ctx: QuoteContext,
): { form: QuoteForm; firstItemId: string | null } {
  const created = rowsToItems(rows, mode, name, ctx)
  if (!created.length) return { form, firstItemId: null }
  const firstItemId = created[0].id
  if (form.items.length === 1 && isBlankItem(form.items[0])) {
    const description = !form.description.trim() && created.length === 1 ? created[0].name : form.description
    return { form: { ...form, description, items: created }, firstItemId }
  }
  // Mesma regra de "Adicionar item": a descrição vira o nome do primeiro bloco.
  const items =
    form.items.length === 1 && !form.items[0].name.trim() && form.description.trim()
      ? [{ ...form.items[0], name: form.description }]
      : form.items
  return { form: { ...form, items: [...items, ...created] }, firstItemId }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run (em `app/`): `npx vitest run`, `npx tsc -b`, `npx oxlint`
Expected: verde.

- [ ] **Step 5: Commit**

```bash
git add app/src/quote/mergeImport.ts app/src/quote/mergeImport.test.ts
git commit -m "feat(quote): merge import rows into the quote form (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Janela modal acessível e `ImportFilesDialog`

**Files:**
- Create: `app/src/ui/Modal.tsx`, `app/src/quote/ImportFilesDialog.tsx`
- Test: `app/src/ui/Modal.test.tsx`, `app/src/quote/ImportFilesDialog.test.tsx`

**Interfaces:**
- Consumes: `readImportFile`, `reestimateRow`, `importSummary`, `ImportRow` (Task 2); `ImportMode` (Task 3); `QuoteContext`; `Chip`, `Swatch`, `EmptyState`, `errorCls`, `surfaceCls`, `h2Cls`; `buttonCls`, `secondaryButtonCls`, `inputCls`, `TextInput`; `formatG` (`../stock/format`), `formatHours`; `CloseIcon`, `AlertIcon`, `UploadIcon`.
- Produces:
```tsx
// ui/Modal.tsx
export function Modal(props: {
  labelledBy: string; describedBy?: string; onClose: () => void
  initialFocus?: RefObject<HTMLElement | null>; className?: string; children: ReactNode
}): JSX.Element

// quote/ImportFilesDialog.tsx
export function ImportFilesDialog(props: {
  files: File[]
  ctx: QuoteContext
  /** Descrição do orçamento: padrão do "Nome do item". */
  defaultName: string
  onCancel: () => void
  onAdd: (rows: ImportRow[], mode: ImportMode, name: string) => void
  /** Ponto de extensão da Tarefa 6 ("Fatiar no agente" na linha). */
  rowAction?: (row: ImportRow, canSlice: boolean) => ReactNode
  /** Tarefa 6: a linha exata (valores do agente) no lugar da lida. */
  resolveRow?: (row: ImportRow) => ImportRow
  /** Tarefa 6: avisa que a linha foi removida (descarta o job). */
  onRowRemoved?: (id: string) => void
}): JSX.Element
```
Rótulos acessíveis: título "Importar arquivos"; `ul` "Arquivos"; por linha `Nome de <arquivo>`, `Quantidade de <arquivo>`, `Filamento de <arquivo>`, `Remover <arquivo> da lista`; botão fechar "Fechar"; rádios "Itens separados" / "Um item só" num `fieldset` "Como adicionar"; campo "Nome do item"; botões "Cancelar" e "Adicionar ao orçamento"; região `role="status"` no rodapé.

- [ ] **Step 1: Escrever os testes que falham**

`app/src/ui/Modal.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Modal } from './Modal'

function Harness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>abrir</button>
      {open && (
        <Modal labelledBy="t" onClose={() => { onClose(); setOpen(false) }}>
          <h2 id="t">Janela</h2>
          <input aria-label="primeiro" />
          <button>último</button>
        </Modal>
      )}
    </>
  )
}

test('abre com foco dentro, prende o Tab, fecha com Esc e devolve o foco', async () => {
  const onClose = vi.fn()
  render(<Harness onClose={onClose} />)
  const opener = screen.getByRole('button', { name: 'abrir' })
  await userEvent.click(opener)
  expect(screen.getByRole('dialog', { name: 'Janela' })).toHaveAttribute('aria-modal', 'true')
  expect(screen.getByLabelText('primeiro')).toHaveFocus()
  await userEvent.tab()
  expect(screen.getByRole('button', { name: 'último' })).toHaveFocus()
  await userEvent.tab() // volta ao começo, sem sair da janela
  expect(screen.getByLabelText('primeiro')).toHaveFocus()
  await userEvent.tab({ shift: true })
  expect(screen.getByRole('button', { name: 'último' })).toHaveFocus()
  await userEvent.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(opener).toHaveFocus()
})
```

`app/src/quote/ImportFilesDialog.test.tsx`:
```tsx
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'
import { ImportFilesDialog } from './ImportFilesDialog'
import { gcodeFile, tetraFile } from './testFixtures'

const abs = { ...SEED_FILAMENTS[0], id: 'abs', type: 'ABS', colorName: 'Branco' }
const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: [...SEED_FILAMENTS, abs], settings: SEED_SETTINGS }
const three = () => [gcodeFile(), tetraFile(), new File(['lixo'], 'ruim.gcode')]

function setup(files = three()) {
  const onAdd = vi.fn()
  const onCancel = vi.fn()
  render(<ImportFilesDialog files={files} ctx={ctx} defaultName="Kit" onAdd={onAdd} onCancel={onCancel} />)
  return { onAdd, onCancel }
}
const add = () => screen.getByRole('button', { name: 'Adicionar ao orçamento' })

test('3 arquivos mostram 3 linhas: exato, estimado e erro', async () => {
  setup()
  await screen.findByText('Não consegui ler este arquivo.')
  const list = screen.getByRole('list', { name: 'Arquivos' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(3)
  expect(within(list).getAllByText('estimado')).toHaveLength(1)
  expect(within(list).getByText('50 g · 2h00')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('3 arquivos lidos: 1 estimado, 1 com erro. O com erro não entra.')
})

test('Adicionar fica desativado enquanto lê e depois ativa', async () => {
  setup()
  expect(add()).toBeDisabled()
  expect(screen.getAllByText('Lendo…').length).toBeGreaterThan(0)
  await screen.findByText('Não consegui ler este arquivo.')
  expect(add()).toBeEnabled()
})

test('só com erro, Adicionar fica desativado', async () => {
  setup([new File(['lixo'], 'ruim.gcode')])
  await screen.findByText('Não consegui ler este arquivo.')
  expect(add()).toBeDisabled()
})

test('alternar o modo mostra o Nome do item com a descrição como padrão', async () => {
  setup()
  await screen.findByText('Não consegui ler este arquivo.')
  expect(screen.queryByLabelText('Nome do item')).toBeNull()
  await userEvent.click(screen.getByRole('radio', { name: /Um item só/ }))
  expect(screen.getByLabelText('Nome do item')).toHaveValue('Kit')
})

test('uma linha só esconde o modo', async () => {
  setup([tetraFile()])
  await screen.findByText('estimado')
  expect(screen.queryByRole('radio', { name: /Itens separados/ })).toBeNull()
})

test('trocar o filamento de uma linha estimada recalcula o peso', async () => {
  setup()
  await screen.findByText('estimado')
  expect(screen.getByText('83 g · 5h32')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Filamento de tetra.stl'), 'abs')
  expect(screen.getByText('69 g · 4h36')).toBeInTheDocument()
})

test('remover uma linha tira ela da lista; sem linhas aparece o estado vazio', async () => {
  setup([gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Remover peca.gcode da lista' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  await userEvent.click(screen.getByRole('button', { name: 'Remover tetra.stl da lista' }))
  expect(screen.getByText('Nenhum arquivo na lista.')).toBeInTheDocument()
  expect(add()).toBeDisabled()
})

test('editar nome e quantidade vai para onAdd; erro não entra', async () => {
  const { onAdd } = setup()
  await screen.findByText('Não consegui ler este arquivo.')
  const nome = screen.getByLabelText('Nome de peca.gcode')
  await userEvent.clear(nome)
  await userEvent.type(nome, 'Vaso')
  const qtd = screen.getByLabelText('Quantidade de peca.gcode')
  await userEvent.clear(qtd)
  await userEvent.type(qtd, '3')
  await userEvent.click(add())
  const [rows, mode] = onAdd.mock.calls[0]
  expect(mode).toBe('separate')
  expect(rows.map((r: { name: string; quantity: number; kind: string }) => [r.name, r.quantity, r.kind])).toEqual([
    ['Vaso', 3, 'sliced'],
    ['tetra', 1, 'model'],
    ['ruim', 1, 'error'],
  ])
})

test('Cancelar, Fechar e Esc chamam onCancel', async () => {
  const { onCancel } = setup([tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
  await userEvent.keyboard('{Escape}')
  expect(onCancel).toHaveBeenCalledTimes(3)
})
```
Os totais "5h32" e "4h36" vêm de `formatHours(83/15)` e `formatHours(69/15)`; se o arredondamento der um minuto diferente, ajuste o teste ao valor que `formatHours` devolve, não a implementação.

- [ ] **Step 2: Rodar e ver falhar**

Run (em `app/`): `npx vitest run src/ui/Modal.test.tsx src/quote/ImportFilesDialog.test.tsx`
Expected: FAIL (módulos não existem).

- [ ] **Step 3: Implementar**

`app/src/ui/Modal.tsx` (o jsdom não tem `showModal`, então foco preso, Esc e devolução do foco são feitos à mão; o plano UX permite essa alternativa):
```tsx
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * Janela modal: tela cheia no celular, centrada a partir de 768 px. Prende o foco, fecha com Esc
 * e devolve o foco a quem a abriu. `className` define a largura no PC (ex.: `md:w-[min(960px,calc(100vw-64px))]`).
 */
export function Modal({
  labelledBy,
  describedBy,
  onClose,
  initialFocus,
  className = '',
  children,
}: {
  labelledBy: string
  describedBy?: string
  onClose: () => void
  initialFocus?: RefObject<HTMLElement | null>
  className?: string
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    const target = initialFocus?.current ?? panel?.querySelector<HTMLElement>(FOCUSABLE) ?? panel
    target?.focus()
    return () => previous?.focus?.()
  }, [initialFocus])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const panel = panelRef.current
      if (!panel) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)] // jsdom não calcula layout: sem filtro de visibilidade
      if (!items.length) {
        e.preventDefault()
        panel.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!panel.contains(active)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-[rgb(20_24_28/0.55)] md:items-center md:p-6">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`flex h-dvh w-full flex-col overflow-hidden bg-white outline-none md:h-auto md:max-h-[90dvh] md:rounded-xl md:border md:border-zinc-300 dark:bg-zinc-900 md:dark:border-zinc-700 ${className}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
```
`app/src/quote/ImportFilesDialog.tsx`:
```tsx
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { formatHours } from '../domain/duration'
import { newId } from '../domain/ids'
import { formatG } from '../stock/format'
import { Modal } from '../ui/Modal'
import { buttonCls, inputCls, secondaryButtonCls, TextInput } from '../ui/fields'
import { AlertIcon, CloseIcon, UploadIcon } from '../ui/icons'
import { Chip, EmptyState, errorCls, h2Cls } from '../ui/layout'
import type { QuoteContext } from './form'
import { IMPORT_ACCEPT, importSummary, readImportFile, reestimateRow, type ImportRow } from './importFiles'
import type { ImportMode } from './mergeImport'

interface Entry { id: string; file: File; row: ImportRow | null }

const noop = (r: ImportRow) => r

function FilamentSelect({ row, ctx, onChange }: { row: ImportRow; ctx: QuoteContext; onChange: (filamentId: string) => void }) {
  if (row.materials.length > 1) {
    const names = row.materials.map((m) => ctx.filaments.find((f) => f.id === m.filamentId)).map((f) => (f ? `${f.type} ${f.colorName}` : 'Filamento removido'))
    const text = `${row.materials.length} cores: ${names.join(', ')}`
    return (
      <span className="flex min-h-[42px] min-w-0 items-center gap-1.5" title={text}>
        {row.materials.map((m, i) => (
          <i key={i} aria-hidden className="size-4 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/.25)]" style={{ backgroundColor: ctx.filaments.find((f) => f.id === m.filamentId)?.colorHex }} />
        ))}
        <span className="truncate text-sm">{text}</span>
      </span>
    )
  }
  const current = row.materials[0]?.filamentId ?? ''
  return (
    <span className="relative block">
      <i
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/.25)]"
        style={{ backgroundColor: ctx.filaments.find((f) => f.id === current)?.colorHex ?? 'transparent' }}
      />
      <select aria-label={`Filamento de ${row.file.name}`} className={`${inputCls} pl-[38px]`} value={current} onChange={(e) => onChange(e.target.value)}>
        {ctx.filaments.filter((f) => !f.archived || f.id === current).map((f) => (
          <option key={f.id} value={f.id}>{f.type} {f.colorName} ({f.brand})</option>
        ))}
      </select>
    </span>
  )
}

export function ImportFilesDialog({
  files,
  ctx,
  defaultName,
  onCancel,
  onAdd,
  rowAction,
  resolveRow = noop,
  onRowRemoved,
}: {
  files: File[]
  ctx: QuoteContext
  defaultName: string
  onCancel: () => void
  onAdd: (rows: ImportRow[], mode: ImportMode, name: string) => void
  rowAction?: (row: ImportRow, canSlice: boolean) => ReactNode
  resolveRow?: (row: ImportRow) => ImportRow
  onRowRemoved?: (id: string) => void
}) {
  const titleId = useId()
  const subtitleId = useId()
  const moreRef = useRef<HTMLInputElement>(null)
  const [entries, setEntries] = useState<Entry[]>(() => files.map((file) => ({ id: newId(), file, row: null })))
  const [mode, setMode] = useState<ImportMode>('separate')
  const [itemName, setItemName] = useState<string | null>(null)
  const [focusAfterRemove, setFocusAfterRemove] = useState<number | null>(null)
  const started = useRef(false)
  const bodyRef = useRef<HTMLDivElement>(null)

  const read = useCallback(
    (list: Entry[]) => {
      for (const e of list) {
        void readImportFile(e.file, ctx, e.id).then((row) => setEntries((es) => es.map((x) => (x.id === e.id ? { ...x, row } : x))))
      }
    },
    [ctx],
  )
  const [initial] = useState(entries)
  useEffect(() => {
    if (started.current) return
    started.current = true
    read(initial)
  }, [read, initial])

  const rows = entries.map((e) => (e.row ? resolveRow(e.row) : null))
  const loaded = rows.filter((r): r is ImportRow => !!r)
  const loading = entries.length - loaded.length
  const valid = loaded.filter((r) => r.kind !== 'error')
  const showMode = valid.length > 1
  const fallbackName = defaultName.trim() || valid[0]?.name || ''
  const nameValue = itemName ?? fallbackName
  const canSlice = mode === 'separate' || valid.length <= 1

  const patchRow = (id: string, fn: (r: ImportRow) => ImportRow) =>
    setEntries((es) => es.map((e) => (e.id === id && e.row ? { ...e, row: fn(e.row) } : e)))

  const remove = (index: number) => {
    onRowRemoved?.(entries[index].id)
    setEntries((es) => es.filter((_, i) => i !== index))
    setFocusAfterRemove(index)
  }
  useEffect(() => {
    if (focusAfterRemove === null) return
    const buttons = bodyRef.current?.querySelectorAll<HTMLElement>('[data-remove]')
    if (buttons && buttons.length) buttons[Math.min(focusAfterRemove, buttons.length - 1)].focus()
    else moreRef.current?.parentElement?.querySelector<HTMLElement>('input')?.focus()
    setFocusAfterRemove(null)
  }, [focusAfterRemove, entries.length])

  const status = loading > 0 ? `Lendo ${loaded.length} de ${entries.length}…` : importSummary(loaded)
  const noneValid = loading === 0 && valid.length === 0

  return (
    <Modal
      labelledBy={titleId}
      describedBy={subtitleId}
      onClose={onCancel}
      className="md:w-[min(720px,calc(100vw-48px))] lg:w-[min(960px,calc(100vw-64px))]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-zinc-300 px-4 py-3 dark:border-zinc-700">
        <div className="min-w-0">
          <h2 id={titleId} className={h2Cls}>Importar arquivos</h2>
          <p id={subtitleId} className="m-0 text-[13px] text-zinc-500">{entries.length} {entries.length === 1 ? 'arquivo' : 'arquivos'}</p>
        </div>
        <button type="button" aria-label="Fechar" className="grid size-11 shrink-0 place-items-center rounded-lg border border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:hover:text-zinc-100" onClick={onCancel}>
          <CloseIcon size={16} stroke={2} />
        </button>
      </div>

      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {showMode && (
          <fieldset className="m-0 mb-4 min-w-0 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-medium text-zinc-500">Como adicionar</legend>
            <div className="flex flex-wrap gap-2">
              {([['separate', 'Itens separados', 'Cada arquivo vira um item com preço próprio.'], ['single', 'Um item só', 'As peças viram um kit, com peso e tempo somados.']] as const).map(([value, label, hint]) => (
                <label key={value} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] border border-zinc-300 px-4 has-[:checked]:border-orange-600 has-[:checked]:bg-orange-50 has-[:checked]:text-zinc-950 has-[:focus-visible]:outline-2 dark:border-zinc-700 dark:has-[:checked]:border-orange-300 dark:has-[:checked]:bg-orange-950 dark:has-[:checked]:text-zinc-100">
                  <input type="radio" name="import-mode" className="size-4 accent-orange-600" checked={mode === value} aria-describedby={`${value}-hint`} onChange={() => setMode(value)} />
                  {label}
                  <span id={`${value}-hint`} className="sr-only">{hint}</span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 mb-0 text-[12.5px] text-zinc-500">
              {mode === 'separate' ? 'Cada arquivo vira um item com preço próprio.' : 'As peças viram um kit, com peso e tempo somados.'}
            </p>
            {mode === 'single' && (
              <div className="mt-3 max-w-md">
                <TextInput label="Nome do item" value={nameValue} onChange={setItemName} />
              </div>
            )}
          </fieldset>
        )}

        {entries.length === 0 ? (
          <EmptyState
            action={
              <label className={`${secondaryButtonCls} cursor-pointer`}>
                <UploadIcon size={16} stroke={2} />
                Escolher arquivos
                <input
                  ref={moreRef}
                  type="file"
                  multiple
                  accept={IMPORT_ACCEPT}
                  className="sr-only"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    if (!picked.length) return
                    const added = picked.map((file) => ({ id: newId(), file, row: null as ImportRow | null }))
                    setEntries(added)
                    read(added)
                  }}
                />
              </label>
            }
          >
            Nenhum arquivo na lista.
          </EmptyState>
        ) : (
          <ul aria-label="Arquivos" className="m-0 list-none divide-y divide-zinc-300 rounded-xl border border-zinc-300 p-0 dark:divide-zinc-700 dark:border-zinc-700">
            {entries.map((e, i) => {
              const row = rows[i]
              const fname = e.file.name
              const removeBtn = (
                <button
                  type="button"
                  data-remove
                  aria-label={`Remover ${fname} da lista`}
                  className="grid size-11 shrink-0 place-items-center rounded-lg border border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:hover:text-zinc-100"
                  onClick={() => remove(i)}
                >
                  <CloseIcon size={16} stroke={2} />
                </button>
              )
              if (row && row.kind === 'error') {
                return (
                  <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="m-0 truncate font-medium" title={fname}>{fname}</p>
                      <p className={`m-0 mt-1 flex items-center gap-1.5 ${errorCls}`}>
                        <AlertIcon size={16} stroke={2} />
                        {row.message}
                      </p>
                    </div>
                    {removeBtn}
                  </li>
                )
              }
              const grams = row ? row.materials.reduce((s, m) => s + m.grams, 0) : 0
              return (
                <li key={e.id} aria-busy={!row || undefined} className="px-4 py-3">
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2 lg:flex-nowrap">
                    <div className="min-w-0 flex-1 basis-56 lg:basis-0">
                      <input aria-label={`Nome de ${fname}`} className={inputCls} value={row?.name ?? e.file.name} disabled={!row} onChange={(ev) => patchRow(e.id, (r) => ({ ...r, name: ev.target.value }))} />
                      <p className="m-0 mt-1 truncate text-[12.5px] text-zinc-500" title={fname}>{fname}</p>
                    </div>
                    <input
                      aria-label={`Quantidade de ${fname}`}
                      inputMode="numeric"
                      className={`${inputCls} w-22`}
                      value={row?.quantity ?? 1}
                      disabled={!row}
                      onChange={(ev) => {
                        const n = Math.min(999, Math.max(1, Math.round(Number(ev.target.value.replace(/\D/g, '')) || 1)))
                        patchRow(e.id, (r) => ({ ...r, quantity: n }))
                      }}
                    />
                    <div className="basis-full md:basis-60 lg:w-60 lg:flex-none lg:basis-auto">
                      {row && <FilamentSelect row={row} ctx={ctx} onChange={(fid) => patchRow(e.id, (r) => reestimateRow(r, fid, ctx))} />}
                    </div>
                    <div className="num min-w-0 text-sm lg:w-38">
                      {row ? (
                        <>
                          <span>{formatG(grams)} · {formatHours(row.hours)}</span>{' '}
                          {row.estimated && <Chip tone="warn">estimado</Chip>}
                          {row.message && <p className="m-0 mt-1 text-[12.5px] text-amber-900 dark:text-amber-200">{row.message}</p>}
                        </>
                      ) : (
                        <span className="text-zinc-500">Lendo…</span>
                      )}
                    </div>
                    {row && rowAction?.(row, canSlice)}
                    {removeBtn}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-300 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] dark:border-zinc-700">
        <p id={`${titleId}-status`} role="status" className="m-0 mr-auto min-w-0 flex-1 text-[13px] text-zinc-500 md:flex-none">{status}</p>
        <button type="button" className={`${secondaryButtonCls} max-md:flex-1`} onClick={onCancel}>Cancelar</button>
        <button
          type="button"
          className={`${buttonCls} max-md:flex-1`}
          disabled={loading > 0 || valid.length === 0}
          aria-describedby={noneValid ? `${titleId}-status` : undefined}
          onClick={() => onAdd(loaded, mode, nameValue)}
        >
          Adicionar ao orçamento
        </button>
      </div>
    </Modal>
  )
}
```
Notas para quem implementa: o padrão de foco inicial é o primeiro campo da janela (o botão Fechar vem antes no DOM; para abrir no primeiro "Nome de …", passe `initialFocus` com uma ref ao primeiro campo nome quando existir). Se o foco inicial no botão "Fechar" atrapalhar o teste de teclado do `ux-ui`, ajuste com `initialFocus`. O aviso de progresso da leitura anuncia a cada atualização; o plano UX pede de 25% em 25%: aceite assim e deixe a refinação para a validação do `ux-ui`.

- [ ] **Step 4: Rodar e ver passar**

Run (em `app/`): `npx vitest run`, `npx tsc -b`, `npx oxlint`
Expected: verde.

- [ ] **Step 5: Commit**

```bash
git add app/src/ui/Modal.tsx app/src/ui/Modal.test.tsx app/src/quote/ImportFilesDialog.tsx app/src/quote/ImportFilesDialog.test.tsx
git commit -m "feat(quote): accessible modal and Importar arquivos dialog (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Entradas no orçamento (vários arquivos, arrastar, "Importar arquivos")

**Files:**
- Modify: `app/src/quote/QuickQuoteEditor.tsx`, `app/src/quote/ItemEditor.tsx`
- Modify (testes antigos): `app/src/quote/QuickQuoteEditor.test.tsx`
- Delete: `app/src/quote/QuickQuoteEditor.slice.test.tsx` (o fluxo do painel de fatiar sai do editor; a Tarefa 6 traz os testes novos)
- Test: `app/src/quote/QuickQuoteEditor.import.test.tsx`

**Interfaces:**
- Consumes: `ImportFilesDialog` (Task 4), `applyImport` / `ImportMode` (Task 3), `IMPORT_ACCEPT` / `ImportRow` (Task 2), `parseSlicedFile`.
- Produces: `ItemEditor` troca `onFile?: (file: File) => void` por `onFiles?: (files: File[]) => void`. `QuickQuoteEditor` ganha o mapa `modelFiles: Record<string, File>` (`itemId -> File`) que a Tarefa 6 usa.

Decisão: o editor deixa de abrir o `ConnectedSlicePanel` (STL e 3MF cru agora passam pela janela). `slice/SlicePanel.tsx` continua existindo para as peças de projeto.

- [ ] **Step 1: Escrever os testes que falham**

`app/src/quote/QuickQuoteEditor.import.test.tsx`:
```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { calculateQuote } from '../calc/calculateQuote'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Quote } from '../domain/types'
import type { QuoteContext } from './form'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { gcodeFile, tetraFile } from './testFixtures'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const column = () => screen.getByRole('heading', { level: 1 }).closest('header')!.parentElement as HTMLElement

test('o botão de arquivos aceita vários e inclui .stl e .obj', () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const input = screen.getByLabelText('Escolher arquivos')
  expect(input).toHaveAttribute('multiple')
  expect(input).toHaveAttribute('accept', '.gcode,.gco,.gx,.3mf,.stl,.obj')
})

test('um .gcode só preenche o item sem abrir a janela', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), gcodeFile())
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('um .stl abre a janela e Adicionar preenche o item com selo estimado', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  const dialog = await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(dialog).not.toBeInTheDocument()
  expect(screen.getByLabelText('Descrição')).toHaveValue('tetra')
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('83')
  expect(screen.getByText('1 item adicionado.')).toBeInTheDocument()
})

test('dois arquivos viram dois itens separados', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByRole('heading', { level: 3, name: 'peca' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'tetra' })).toBeInTheDocument()
  expect(screen.getByText('2 itens adicionados.')).toBeInTheDocument()
})

test('"Um item só" soma tudo num item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('radio', { name: /Um item só/ }))
  await userEvent.clear(screen.getByLabelText('Nome do item'))
  await userEvent.type(screen.getByLabelText('Nome do item'), 'Kit')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByLabelText('Descrição')).toHaveValue('Kit')
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('133') // 50 + 83
})

test('Cancelar não muda o orçamento', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('0')
})

test('com 2 itens aparece o botão Importar arquivos (vários)', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  const input = screen.getByLabelText('Importar arquivos')
  expect(input).toHaveAttribute('multiple')
  await userEvent.upload(input, [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4)
})

test('arquivo fatiado de um bloco ainda preenche só aquele item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  await userEvent.upload(screen.getByLabelText('Arquivos de Item 2'), gcodeFile())
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.getAllByLabelText('Gramas 1')[0]).toHaveValue('0')
  expect(screen.getAllByLabelText('Gramas 1')[1]).toHaveValue('50')
})

test('arrastar 3 arquivos mostra a camada; soltar abre a janela', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const dt = { types: ['Files'], items: [{}, {}, {}], files: [gcodeFile(), tetraFile()] }
  fireEvent.dragEnter(column(), { dataTransfer: dt })
  expect(screen.getByText('Solte para importar 3 arquivos')).toBeInTheDocument()
  fireEvent.dragLeave(column(), { dataTransfer: dt })
  expect(screen.queryByText(/Solte para importar/)).toBeNull()
  fireEvent.dragEnter(column(), { dataTransfer: dt })
  fireEvent.drop(column(), { dataTransfer: dt })
  expect(await screen.findByRole('dialog', { name: 'Importar arquivos' })).toBeInTheDocument()
  expect(screen.queryByText(/Solte para importar/)).toBeNull()
})

test('orçamento congelado não mostra a camada nem abre a janela', () => {
  const breakdown = calculateQuote({
    materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
    printer: SEED_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  const quote: Quote = {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: SEED_PRINTERS[0].id,
    printHours: 1, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }],
    overrides: {}, finalPriceCents: 9900, status: 'sent', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false,
    snapshot: { breakdown, printerName: '', channelName: '', materials: [], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0 },
  }
  render(<QuickQuoteEditor ctx={ctx} initial={quote} />)
  const dt = { types: ['Files'], items: [{}], files: [gcodeFile(), tetraFile()] }
  fireEvent.dragEnter(column(), { dataTransfer: dt })
  expect(screen.queryByText(/Solte para importar/)).toBeNull()
  fireEvent.drop(column(), { dataTransfer: dt })
  expect(screen.queryByRole('dialog')).toBeNull()
})
```
No teste "Importar arquivos (vários)": com 2 itens iniciais ("Item 1" em branco e "Item 2" em branco) o orçamento não é de 1 item em branco, então os 2 arquivos entram no fim e a tela passa a ter 4 `h3`.

Atualize `QuickQuoteEditor.test.tsx`: troque todos os `getByLabelText('Arquivo fatiado')` por `getByLabelText('Escolher arquivos')` e `getByLabelText('Arquivo fatiado de Item 2')` por `getByLabelText('Arquivos de Item 2')`. Apague o teste "remover o item de um arquivo pendente descarta o fatiamento" (o painel não existe mais no editor; a Tarefa 6 testa o descarte do job). Apague `QuickQuoteEditor.slice.test.tsx`.

- [ ] **Step 2: Rodar e ver falhar**

Run (em `app/`): `npx vitest run src/quote/QuickQuoteEditor`
Expected: FAIL (rótulos e janela ainda não existem).

- [ ] **Step 3: Implementar**

`ItemEditor.tsx`:
- Importe `IMPORT_ACCEPT` de `./importFiles`.
- Troque a prop `onFile?: (file: File) => void` por `onFiles?: (files: File[]) => void` (comentário: "Link 'Preencher com arquivo fatiado' do bloco (só com vários itens); aceita vários arquivos.").
- No `label` do link: classe de `py-1` para `min-h-11`, mantendo o resto (`inline-flex cursor-pointer items-center gap-1.5 rounded min-h-11 text-[13.5px] ...`). O `input` vira:
```tsx
<input
  type="file"
  multiple
  aria-label={`Arquivos de ${name}`}
  accept={IMPORT_ACCEPT}
  className="sr-only"
  disabled={frozen}
  onChange={(e) => {
    const picked = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (picked.length) onFiles(picked)
  }}
/>
```
(com o `{onFiles && (...)}` no lugar de `{onFile && (...)}`). O texto do link continua "Preencher com arquivo fatiado".

`QuickQuoteEditor.tsx`:
1. Imports: remova `ConnectedSlicePanel`; acrescente `ImportFilesDialog`, `applyImport` + `ImportMode`, `IMPORT_ACCEPT` + `ImportRow`, `Modal` não (só o diálogo), e `type DragEvent`.
2. Remova o estado `sliceFile` e tudo que o usa (`setSliceFile`, `sliceItem`, `slicePrinter`, o bloco `{sliceFile && slicePrinter && ...}`), e a função `onFile` antiga. Em `removeItem`, troque `setSliceFile(...)` por `setModelFiles(({ [id]: _gone, ...rest }) => rest)`.
3. Novos estados e funções (junto dos outros `useState`):
```tsx
const [importing, setImporting] = useState<File[] | null>(null)
const [modelFiles, setModelFiles] = useState<Record<string, File>>({}) // itemId -> arquivo 3D, só na memória da tela
const [announce, setAnnounce] = useState('')
const [drag, setDrag] = useState<number | null>(null)
const dragDepth = useRef(0)
const descRef = useRef<HTMLDivElement>(null)

const SLICED_EXT = /\.(gcode|gco|gx)$/i

/** `itemId` só vale para um único arquivo fatiado (preenche aquele item); o resto abre a janela. */
async function handleFiles(files: File[], itemId: string | null) {
  if (!files.length) return
  setParseWarnings([])
  if (files.length === 1 && itemId) {
    const file = files[0]
    const lower = file.name.toLowerCase()
    if (SLICED_EXT.test(lower) || lower.endsWith('.3mf')) {
      const parsed = await parseSlicedFile(file)
      if (!parsed.warnings.includes('not-sliced')) {
        applyParsed(parsed, itemId)
        return
      }
    }
  }
  setImporting(files)
}

function onImportAdd(rows: ImportRow[], mode: ImportMode, name: string) {
  const { form: next, firstItemId } = applyImport(form, rows, mode, name, ctx)
  const valid = rows.filter((r) => r.kind !== 'error')
  setForm(next)
  // Só o item de um arquivo (itens separados) guarda o arquivo 3D para "Fatiar no agente".
  if (mode === 'separate' || valid.length === 1) {
    setModelFiles((m) => ({ ...m, ...Object.fromEntries(valid.filter((r) => r.kind === 'model').map((r) => [r.id, r.file])) }))
  }
  setImporting(null)
  const n = mode === 'separate' || valid.length === 1 ? valid.length : 1
  setAnnounce(n === 1 ? '1 item adicionado.' : `${n} itens adicionados.`)
  focusItemId.current = firstItemId
}

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
const dropHandlers = {
  onDragEnter: (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragDepth.current += 1
    if (!frozen) setDrag(e.dataTransfer.items?.length ?? 0)
  },
  onDragOver: (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = frozen ? 'none' : 'copy'
  },
  onDragLeave: (e: DragEvent) => {
    if (!hasFiles(e)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDrag(null)
  },
  onDrop: (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragDepth.current = 0
    setDrag(null)
    if (frozen) return
    void handleFiles(Array.from(e.dataTransfer.files), multi ? null : item.id)
  },
}
```
4. O efeito de foco passa a dar foco em "Descrição" quando o item novo não tem bloco (orçamento de 1 item) e roda a cada mudança de itens:
```tsx
useEffect(() => {
  const id = focusItemId.current
  if (!id) return
  focusItemId.current = null
  const block = listRef.current?.querySelector<HTMLInputElement>(`[data-item-id="${id}"] input:not([type="file"])`)
  ;(block ?? descRef.current?.querySelector<HTMLInputElement>('input'))?.focus()
}, [form.items])
```
5. JSX: a coluna ganha `relative` e os handlers: `<div {...dropHandlers} className="relative min-w-0 min-[1100px]:col-start-1 min-[1100px]:row-start-1">`. Logo no início dela:
```tsx
{drag !== null && !frozen && (
  <div role="presentation" className="absolute inset-0 z-20 flex items-center justify-center gap-3 rounded-xl border-2 border-dashed border-orange-600 bg-orange-50/90 text-zinc-900 transition-opacity duration-150 motion-reduce:transition-none max-md:hidden dark:border-orange-300 dark:bg-zinc-950/85 dark:text-zinc-100">
    <UploadIcon size={28} stroke={1.6} />
    <strong className="font-semibold">{drag > 1 ? `Solte para importar ${drag} arquivos` : drag === 1 ? 'Solte para importar o arquivo' : 'Solte para importar'}</strong>
  </div>
)}
<p role="status" className="sr-only">{announce}</p>
```
6. A caixa tracejada (só com 1 item) vira:
```tsx
<strong className="block font-semibold text-zinc-900 dark:text-zinc-100">Preencher com arquivos</strong>
<small className="text-[13px]">.gcode, .3mf e .gx trazem tempo e gramas exatos. .stl e .obj recebem uma estimativa.<span className="max-md:hidden"> Ou arraste os arquivos para cá.</span></small>
<input type="file" multiple aria-label="Escolher arquivos" accept={IMPORT_ACCEPT} className="sr-only"
  onChange={(e) => { const picked = Array.from(e.target.files ?? []); e.target.value = ''; void handleFiles(picked, item.id) }} />
```
7. Envolva o `TextInput` "Descrição" em `<div ref={descRef}>…</div>` (é filho da grade de 2 colunas; o `div` ocupa a mesma célula).
8. Ao lado de "Adicionar item", quando `multi`:
```tsx
<div className="mt-5 flex flex-wrap gap-2">
  <button type="button" className={secondaryButtonCls} onClick={addItem}><PlusIcon size={16} stroke={2} />Adicionar item</button>
  {multi && (
    <label className={`${secondaryButtonCls} cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40`}>
      <UploadIcon size={16} stroke={2} />
      Importar arquivos
      <input type="file" multiple aria-label="Importar arquivos" accept={IMPORT_ACCEPT} className="sr-only" disabled={frozen}
        onChange={(e) => { const picked = Array.from(e.target.files ?? []); e.target.value = ''; void handleFiles(picked, null) }} />
    </label>
  )}
</div>
```
(remova a classe `mt-5` do botão antigo, que agora está no `div`.)
9. No `ItemEditor` do modo vários: troque `onFile={(file) => void onFile(file, it.id)}` por `onFiles={(picked) => void handleFiles(picked, picked.length === 1 ? it.id : null)}`.
10. Antes do `</div>` final do componente (fora do `fieldset`), renderize:
```tsx
{importing && (
  <ImportFilesDialog files={importing} ctx={ctx} defaultName={form.description} onCancel={() => setImporting(null)} onAdd={onImportAdd} />
)}
```
11. `modelFiles` ainda não é lido por nenhuma tela (a Tarefa 6 o lê). Para o `oxlint` não acusar variável não usada, leia-o já em `removeItem`/`onImportAdd` (como acima) e, se o linter ainda reclamar do valor, acrescente a leitura na Tarefa 6 antes de commitar; nesta tarefa pode ficar `const [, setModelFiles] = useState<Record<string, File>>({})`.

- [ ] **Step 4: Rodar e ver passar**

Run (em `app/`): `npx vitest run`, `npx tsc -b`, `npx oxlint`
Expected: verde. Procure por outros usos dos rótulos antigos: `git grep -n "Arquivo fatiado" -- app/src` (os de `PartForm` são de outra tela e não mudam).

- [ ] **Step 5: Commit**

```bash
git add app/src/quote
git commit -m "feat(quote): pick or drop several files and review them in a dialog (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Selo "estimado" e "Fatiar no agente" no item e na janela

**Files:**
- Create: `app/src/quote/useSliceJobs.ts`, `app/src/quote/SliceControl.tsx`
- Modify: `app/src/quote/form.ts`, `app/src/quote/QuickQuoteEditor.tsx`, `app/src/quote/QuickQuoteScreen.tsx`, `app/src/quote/ItemEditor.tsx`, `app/src/ui/DurationInput.tsx`
- Test: `app/src/quote/useSliceJobs.test.tsx` (opcional, coberto pelo teste do editor), `app/src/quote/SliceControl.test.tsx`, `app/src/quote/ItemEditor.test.tsx`, `app/src/quote/form.test.ts`, `app/src/ui/DurationInput.test.tsx`, `app/src/quote/QuickQuoteEditor.slice.test.tsx` (novo, no lugar do apagado)

**Interfaces:**
- Consumes: `ImportFilesDialog.rowAction/resolveRow/onRowRemoved` (Task 4); `modelFiles` e `onImportAdd` (Task 5); `rowFromParsed` (Task 2); `createSliceJob`, `watchJob`, `cancelJob`; `hasCapability`, `printerSlicer`; `useOnline`.
- Produces:
```ts
// form.ts
export function withEstimateCleared(item: ItemForm, patch: Partial<ItemForm>): Partial<ItemForm>
// applyParsedSlice passa a gravar estimated: false no item

// useSliceJobs.ts
export type SliceState =
  | { status: 'sending' }
  | { status: 'queued'; jobId: string }
  | { status: 'running'; jobId: string; agentName: string; since: number }
  | { status: 'done'; parsed: ParsedSlice }
  | { status: 'failed'; message: string }
export function useSliceJobs(agents: Agent[], onDone: (key: string, parsed: ParsedSlice) => void): {
  states: Record<string, SliceState>
  blocker: (printer: PrinterProfile) => string | null
  start: (key: string, file: File, printer: PrinterProfile) => Promise<void>
  cancel: (key: string) => void
  discard: (key: string) => void
}

// SliceControl.tsx
export const LINK_BTN_CLS: string
export function SliceControl(props: { state?: SliceState; blocker: string | null; onStart: () => void; onCancel: () => void }): JSX.Element

// ItemEditor: novas props
//   slice?: { state?: SliceState; blocker: string | null; onStart: () => void; onCancel: () => void } | null
//   sliceHint?: 'kit'
// DurationInput: nova prop estimated?: boolean  (ajuda "= 4h32 (estimado)")
// QuickQuoteEditor: nova prop agents?: Agent[]  (padrão [])
```
Chave dos jobs: o `id` da linha da janela, que é também o `id` do item criado. Assim o resultado do agente chega ao item mesmo depois de a janela fechar (decisão 2 do Pedro: "Adicionar" não espera).

- [ ] **Step 1: Escrever os testes que falham**

Em `form.test.ts`:
```ts
test('editar tempo ou gramas de item estimado tira o selo; trocar o filamento não', () => {
  const item = { ...emptyItem(ctx), estimated: true, hoursText: '1h', materials: [{ filamentId: 'f', grams: 10 }] }
  expect(withEstimateCleared(item, { hoursText: '2h' }).estimated).toBe(false)
  expect(withEstimateCleared(item, { materials: [{ filamentId: 'f', grams: 11 }] }).estimated).toBe(false)
  expect(withEstimateCleared(item, { materials: [{ filamentId: 'outro', grams: 10 }] }).estimated).toBeUndefined()
  expect(withEstimateCleared(item, { name: 'x' })).toEqual({ name: 'x' })
  expect(withEstimateCleared({ ...item, estimated: false }, { hoursText: '2h' })).toEqual({ hoursText: '2h' })
})

test('aplicar o fatiamento do agente tira o selo', () => {
  const base = emptyForm(ctx)
  const form = { ...base, items: [{ ...base.items[0], estimated: true }] }
  const { form: next } = applyParsedSlice(form, form.items[0].id, { hours: 3, materials: [{ grams: 42 }], warnings: [] }, ctx)
  expect(next.items[0].estimated).toBe(false)
})
```
Em `ui/DurationInput.test.tsx`:
```tsx
test('item estimado marca a origem na ajuda', () => {
  render(<DurationInput value="4h32" estimated onChange={() => {}} />)
  expect(screen.getByText('= 4h32 (estimado)')).toBeInTheDocument()
})
```
`app/src/quote/SliceControl.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SliceControl } from './SliceControl'

const base = { blocker: null, onStart: vi.fn(), onCancel: vi.fn() }

test('parado: botão Fatiar no agente chama onStart', async () => {
  const onStart = vi.fn()
  render(<SliceControl {...base} onStart={onStart} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(onStart).toHaveBeenCalledOnce()
})

test('bloqueado: botão desativado com o motivo', () => {
  render(<SliceControl {...base} blocker="Fatiar precisa de internet" />)
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toBeDisabled()
  expect(screen.getByText('Fatiar precisa de internet')).toBeInTheDocument()
})

test('estados: enviando, na fila, fatiando e falha', () => {
  const { rerender } = render(<SliceControl {...base} state={{ status: 'sending' }} />)
  expect(screen.getByRole('button', { name: 'Enviando…' })).toBeDisabled()
  rerender(<SliceControl {...base} state={{ status: 'queued', jobId: 'j' }} />)
  expect(screen.getByText('Na fila (aguardando agente)')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()
  rerender(<SliceControl {...base} state={{ status: 'running', jobId: 'j', agentName: 'PC-Oficina', since: Date.now() }} />)
  expect(screen.getByText(/Fatiando no PC-Oficina… 0:0\d/)).toBeInTheDocument()
  rerender(<SliceControl {...base} state={{ status: 'failed', message: 'sem Orca' }} />)
  expect(screen.getByRole('alert')).toHaveTextContent('O fatiamento falhou: sem Orca.')
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
})
```
Em `ItemEditor.test.tsx`:
```tsx
test('item estimado mostra o selo, a ajuda do tempo e o Fatiar no agente', async () => {
  const onStart = vi.fn()
  const item = { ...emptyItem(ctx), name: 'Vaso', hoursText: '4h32', estimated: true }
  render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null}
      slice={{ blocker: null, onStart, onCancel: () => {} }} />,
  )
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.getByText('Peso e tempo calculados pelo volume da malha.')).toBeInTheDocument()
  expect(screen.getByText('= 4h32 (estimado)')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(onStart).toHaveBeenCalledOnce()
})

test('item de vários arquivos não tem Fatiar no agente e explica', () => {
  const item = { ...emptyItem(ctx), name: 'Kit', hoursText: '2h', estimated: true }
  render(<ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null} sliceHint="kit" />)
  expect(screen.queryByRole('button', { name: 'Fatiar no agente' })).toBeNull()
  expect(screen.getByText(/Para o valor exato, fatie o conjunto no fatiador\./)).toBeInTheDocument()
})

test('item sem estimated não mostra o selo', () => {
  render(<ItemEditor item={{ ...emptyItem(ctx), name: 'Vaso' }} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null} />)
  expect(screen.queryByText('estimado')).toBeNull()
})
```
`app/src/quote/QuickQuoteEditor.slice.test.tsx` (substitui o apagado):
```tsx
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, Job } from '../domain/types'
import type { QuoteContext } from './form'

const h = vi.hoisted(() => ({ emit: null as ((job: unknown) => void) | null, createSliceJob: vi.fn(), cancelJob: vi.fn() }))
vi.mock('../agents/jobsClient', () => ({
  createSliceJob: h.createSliceJob,
  cancelJob: h.cancelJob,
  downloadUrl: vi.fn(),
  getJob: vi.fn(),
  watchJob: vi.fn((_id: string, cb: (job: unknown) => void) => { h.emit = cb; return () => {} }),
}))
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { tetraFile } from './testFixtures'

const agent: Agent = {
  id: 'a1', name: 'PC-Oficina', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca', 'slice:orca-flashforge'],
  presets: {}, paused: false, lastSeen: new Date().toISOString(), createdAt: '',
}
const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const job = (patch: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'slice', status: 'queued', requires: 'slice:orca-flashforge',
  payload: { slicer: 'orca-flashforge', inputPath: 'p', fileName: 'tetra.stl', machine: '', process: '', filaments: [], plate: 0 },
  result: null, error: null, agentId: 'a1', attempts: 0, createdAt: new Date().toISOString(), claimedAt: null, heartbeatAt: null, finishedAt: null, ...patch,
})
const done = job({ status: 'done', result: { parsed: { hours: 3, materials: [{ grams: 42 }], warnings: [] }, outputPath: 'o', outputName: 'o.gcode.3mf', log: [] } })

beforeEach(() => {
  vi.clearAllMocks()
  h.createSliceJob.mockResolvedValue(job())
})

async function importTetra() {
  render(<QuickQuoteEditor ctx={ctx} agents={[agent]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
}

test('Fatiar no agente no item: o resultado tira o selo e troca peso e tempo', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(h.createSliceJob).toHaveBeenCalledOnce()
  expect(h.createSliceJob.mock.calls[0][0].name).toBe('tetra.stl')
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(done))
  expect(await screen.findByDisplayValue('3h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('42')
  expect(screen.queryByText('estimado')).toBeNull()
})

test('Fatiar na janela não bloqueia Adicionar: o resultado chega ao item depois', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  await screen.findByText('Na fila (aguardando agente)')
  expect(screen.getByRole('button', { name: 'Adicionar ao orçamento' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => h.emit?.(done))
  expect(await screen.findByDisplayValue('3h00')).toBeInTheDocument()
  expect(screen.queryByText('estimado')).toBeNull()
})

test('resultado que chega com a janela aberta entra exato no Adicionar', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(done))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(await screen.findByDisplayValue('3h00')).toBeInTheDocument()
  expect(screen.queryByText('estimado')).toBeNull()
})

test('editar os gramas de um item estimado tira o selo', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByText('estimado')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Gramas 1'), '0')
  expect(screen.queryByText('estimado')).toBeNull()
})

test('sem agente com o fatiador, o botão fica desativado com o motivo', async () => {
  render(<QuickQuoteEditor ctx={ctx} agents={[]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toBeDisabled()
  expect(screen.getByText(/Nenhum agente com Orca-Flashforge visto nas últimas 24 h/)).toBeInTheDocument()
})

test('falha do agente mostra o erro e Tentar de novo; o selo continua', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(job({ status: 'failed', error: 'Orca fechou' })))
  expect(await screen.findByRole('alert')).toHaveTextContent('O fatiamento falhou: Orca fechou.')
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
  expect(screen.getByText('estimado')).toBeInTheDocument()
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run (em `app/`): `npx vitest run src/quote src/ui`
Expected: FAIL (`withEstimateCleared`, `SliceControl`, `slice`, `agents` não existem).

- [ ] **Step 3: Implementar**

`form.ts`: em `applyParsedSlice`, logo depois de `const next = { ...found }`, acrescente `next.estimated = false`. Acrescente:
```ts
/** Editar o tempo ou os gramas de um item estimado tira o selo "estimado"; trocar só o filamento não. */
export function withEstimateCleared(item: ItemForm, patch: Partial<ItemForm>): Partial<ItemForm> {
  if (!item.estimated || 'estimated' in patch) return patch
  const hoursChanged = patch.hoursText !== undefined && patch.hoursText !== item.hoursText
  const gramsChanged =
    patch.materials !== undefined &&
    (patch.materials.length !== item.materials.length || patch.materials.some((m, i) => m.grams !== item.materials[i].grams))
  return hoursChanged || gramsChanged ? { ...patch, estimated: false } : patch
}
```

`DurationInput.tsx`: nova prop `estimated?: boolean`; a ajuda final vira `` `= ${formatHours(hours as number)}${estimated ? ' (estimado)' : ''}` ``.

`useSliceJobs.ts`:
```ts
import { useCallback, useEffect, useRef, useState } from 'react'
import { hasCapability, printerSlicer } from '../agents/agentsClient'
import { cancelJob, createSliceJob, watchJob } from '../agents/jobsClient'
import { useOnline } from '../app/useOnline'
import type { Agent, PrinterProfile, SliceResult, SlicerKind } from '../domain/types'
import type { ParsedSlice } from '../parser/types'

export type SliceState =
  | { status: 'sending' }
  | { status: 'queued'; jobId: string }
  | { status: 'running'; jobId: string; agentName: string; since: number }
  | { status: 'done'; parsed: ParsedSlice }
  | { status: 'failed'; message: string }

const SLICER_LABELS: Record<SlicerKind, string> = { orca: 'OrcaSlicer', 'orca-flashforge': 'Orca-Flashforge' }

/** Jobs de fatiamento por chave (id da linha da janela = id do item). Usa os presets salvos da impressora. */
export function useSliceJobs(agents: Agent[], onDone: (key: string, parsed: ParsedSlice) => void) {
  const online = useOnline()
  const [states, setStates] = useState<Record<string, SliceState>>({})
  const watchers = useRef(new Map<string, () => void>())
  const jobIds = useRef(new Map<string, string>())
  const doneRef = useRef(onDone)
  const agentsRef = useRef(agents)
  useEffect(() => {
    doneRef.current = onDone
    agentsRef.current = agents
  })
  useEffect(() => {
    const open = watchers.current
    return () => {
      open.forEach((unwatch) => unwatch())
      open.clear()
    }
  }, [])

  const set = useCallback((key: string, state: SliceState | null) => {
    setStates(({ [key]: _old, ...rest }) => (state ? { ...rest, [key]: state } : rest))
  }, [])

  const blocker = useCallback(
    (printer: PrinterProfile): string | null => {
      if (!online) return 'Fatiar precisa de internet'
      const slicer = printerSlicer(printer)
      return hasCapability(agents, `slice:${slicer}`) ? null : `Nenhum agente com ${SLICER_LABELS[slicer]} visto nas últimas 24 h`
    },
    [online, agents],
  )

  const discard = useCallback(
    (key: string) => {
      const id = jobIds.current.get(key)
      if (id) void cancelJob(id).catch(() => {})
      watchers.current.get(key)?.()
      watchers.current.delete(key)
      jobIds.current.delete(key)
      set(key, null)
    },
    [set],
  )

  const cancel = useCallback((key: string) => {
    const id = jobIds.current.get(key)
    if (id) void cancelJob(id).catch(() => {})
  }, [])

  const start = useCallback(
    async (key: string, file: File, printer: PrinterProfile) => {
      watchers.current.get(key)?.()
      watchers.current.delete(key)
      set(key, { status: 'sending' })
      try {
        const presets = printer.slicePresets ?? {}
        const job = await createSliceJob(file, {
          slicer: printerSlicer(printer),
          machine: presets.machine ?? '',
          process: presets.process ?? '',
          filaments: presets.filament ? [presets.filament] : [],
          plate: 0,
        })
        jobIds.current.set(key, job.id)
        set(key, { status: 'queued', jobId: job.id })
        watchers.current.set(
          key,
          watchJob(job.id, (j) => {
            if (j.status === 'queued') set(key, { status: 'queued', jobId: j.id })
            else if (j.status === 'running') {
              const agentName = agentsRef.current.find((a) => a.id === j.agentId)?.name ?? 'agente'
              set(key, { status: 'running', jobId: j.id, agentName, since: new Date(j.claimedAt ?? j.createdAt).getTime() })
            } else if (j.status === 'done') {
              const result = j.result as SliceResult | null
              if (!result) return set(key, { status: 'failed', message: 'resultado vazio' })
              set(key, { status: 'done', parsed: result.parsed })
              doneRef.current(key, result.parsed)
            } else if (j.status === 'failed') set(key, { status: 'failed', message: j.error ?? 'erro desconhecido' })
            else set(key, null) // cancelado
          }),
        )
      } catch (e) {
        set(key, { status: 'failed', message: e instanceof Error ? e.message : String(e) })
      }
    },
    [set],
  )

  return { states, blocker, start, cancel, discard }
}
```

`SliceControl.tsx`:
```tsx
import { useEffect, useId, useState } from 'react'

export const LINK_BTN_CLS =
  'inline-flex min-h-11 items-center rounded text-[13.5px] font-semibold text-orange-700 hover:underline disabled:opacity-40 dark:text-orange-300'

const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [active])
  return now
}

export function SliceControl({
  state,
  blocker,
  onStart,
  onCancel,
}: {
  state?: SliceState
  blocker: string | null
  onStart: () => void
  onCancel: () => void
}) {
  const blockerId = useId()
  const running = state?.status === 'running'
  const now = useNow(running)

  if (state?.status === 'sending') return <button type="button" disabled className={LINK_BTN_CLS}>Enviando…</button>
  if (state?.status === 'queued' || state?.status === 'running') {
    const text = state.status === 'queued' ? 'Na fila (aguardando agente)' : `Fatiando no ${state.agentName}… ${elapsed(now - state.since)}`
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3">
        <span role="status" className="text-[13px]">{text}</span>
        <button type="button" className={LINK_BTN_CLS} onClick={onCancel}>Cancelar</button>
      </span>
    )
  }
  if (state?.status === 'done') return <span role="status" className="text-[13px]">Peso e tempo atualizados pelo fatiamento.</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {state?.status === 'failed' && <span role="alert" className="text-sm text-red-700 dark:text-red-400">O fatiamento falhou: {state.message}.</span>}
      <button type="button" className={LINK_BTN_CLS} disabled={!!blocker} aria-describedby={blocker ? blockerId : undefined} onClick={onStart}>
        {state?.status === 'failed' ? 'Tentar de novo' : 'Fatiar no agente'}
      </button>
      {blocker && <span id={blockerId} className="text-[12.5px] text-amber-900 dark:text-amber-200">{blocker}</span>}
    </span>
  )
}
```
(importe o tipo: `import type { SliceState } from './useSliceJobs'`.)

`ItemEditor.tsx`: novas props `slice` e `sliceHint` (tipos acima), importe `Chip` de `../ui/layout` e `SliceControl`. Antes de `printer`/`time`, monte a faixa e passe `estimated` ao tempo:
```tsx
const strip = item.estimated ? (
  <div className="col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-zinc-500">
    <Chip tone="warn">estimado</Chip>
    <span>Peso e tempo calculados pelo volume da malha.{sliceHint === 'kit' ? ' Para o valor exato, fatie o conjunto no fatiador.' : ''}</span>
    {slice && (
      <span className="md:ml-auto">
        <SliceControl state={slice.state} blocker={slice.blocker} onStart={slice.onStart} onCancel={slice.onCancel} />
      </span>
    )}
  </div>
) : null
```
No `time`: `<DurationInput ... estimated={item.estimated} />`. No modo `single`, o fragmento vira `<>{strip}{printer}{time}{quantity}</>`; no modo bloco, `{strip}` entra dentro da grade `grid-cols-2`, logo depois do campo "Nome do item" e antes de `{printer}`.

`QuickQuoteEditor.tsx`:
1. Prop `agents?: Agent[]` (padrão `[]`, tipo de `../domain/types`). No `QuickQuoteScreen.tsx`, passe `agents={agents}` (a tela já chama `useAgents()`).
2. Estado `kitIds` (`Record<string, true>`) e o hook:
```tsx
const itemsRef = useRef(form.items)
useEffect(() => { itemsRef.current = form.items })
const slices = useSliceJobs(agents, (key, parsed) => {
  // Só aplica se a linha já virou item; senão o resultado fica no estado e entra exato no "Adicionar".
  if (itemsRef.current.some((it) => it.id === key)) applyParsed(parsed, key)
})
```
3. `updateItem` passa a limpar o selo: dentro do `setForm`, troque `{ ...it, ...patch }` por `{ ...it, ...withEstimateCleared(it, patch) }` (importe `withEstimateCleared` de `./form`).
4. `removeItem` também chama `slices.discard(id)` e remove `kitIds[id]`.
5. A janela recebe os pontos de extensão:
```tsx
<ImportFilesDialog
  files={importing} ctx={ctx} defaultName={form.description}
  resolveRow={(row) => { const s = slices.states[row.id]; return s?.status === 'done' ? rowFromParsed(row, s.parsed, ctx) : row }}
  rowAction={(row, canSlice) => {
    if (row.kind !== 'model' || !canSlice) return null
    const printer = ctx.printers[0]
    if (!printer) return null
    return <SliceControl state={slices.states[row.id]} blocker={slices.blocker(printer)} onStart={() => void slices.start(row.id, row.file, printer)} onCancel={() => slices.cancel(row.id)} />
  }}
  onRowRemoved={(id) => slices.discard(id)}
  onCancel={() => { discardPending(); setImporting(null) }}
  onAdd={onImportAdd}
/>
```
com `discardPending = () => Object.keys(slices.states).filter((k) => !form.items.some((it) => it.id === k)).forEach(slices.discard)`.
6. `onImportAdd` passa as linhas resolvidas (com o resultado do agente, se já chegou) e trata o modo "um só":
```tsx
function onImportAdd(rows: ImportRow[], mode: ImportMode, name: string) {
  const resolved = rows.map((r) => { const s = slices.states[r.id]; return s?.status === 'done' ? rowFromParsed(r, s.parsed, ctx) : r })
  const valid = resolved.filter((r) => r.kind !== 'error')
  const separate = mode === 'separate' || valid.length === 1
  if (!separate) rows.forEach((r) => slices.discard(r.id)) // kit: o fatiamento da linha não serve
  const { form: next, firstItemId } = applyImport(form, resolved, mode, name, ctx)
  setForm(next)
  if (separate) setModelFiles((m) => ({ ...m, ...Object.fromEntries(valid.filter((r) => r.kind === 'model').map((r) => [r.id, r.file])) }))
  else if (firstItemId) setKitIds((k) => ({ ...k, [firstItemId]: true }))
  setImporting(null)
  const n = separate ? valid.length : 1
  setAnnounce(n === 1 ? '1 item adicionado.' : `${n} itens adicionados.`)
  focusItemId.current = firstItemId
}
```
(isto substitui a versão da Tarefa 5.)
7. Props de fatiar por item:
```tsx
const sliceFor = (it: ItemForm) => {
  const file = modelFiles[it.id]
  const printer = ctx.printers.find((p) => p.id === it.printerId)
  if (!it.estimated || !file || !printer) return null
  return { state: slices.states[it.id], blocker: slices.blocker(printer), onStart: () => void slices.start(it.id, file, printer), onCancel: () => slices.cancel(it.id) }
}
```
e passe `slice={sliceFor(it)}` e `sliceHint={kitIds[it.id] ? 'kit' : undefined}` aos dois `ItemEditor` (no de item único use `item`).

- [ ] **Step 4: Rodar e ver passar**

Run (em `app/`): `npx vitest run`, `npx tsc -b`, `npx oxlint`
Expected: verde. Se algum teste antigo de `QuickQuoteScreen` falhar por faltar `useAgents` mockado, é por causa de `agents` só vir da tela (não do hook); o editor não chama `useAgents`.

- [ ] **Step 5: Commit**

```bash
git add app/src/quote app/src/ui/DurationInput.tsx app/src/ui/DurationInput.test.tsx
git commit -m "feat(quote): estimated badge and Fatiar no agente on item and dialog row (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Campos novos nas Config e na impressora

**Files:**
- Modify: `app/src/ui/fields.tsx` (`NumberInput` com `id`, `help`, `error`), `app/src/settings/SettingsScreen.tsx`
- Test: `app/src/ui/fields.test.tsx` (novo), `app/src/settings/SettingsScreen.test.tsx`

**Interfaces:**
- Consumes: `DEFAULT_FILL_PERCENT`, `DEFAULT_GRAMS_PER_HOUR` (Task 1).
- Produces: `NumberInput` aceita `id?: string`, `help?: string`, `error?: string`. Com `help`/`error`, o campo vem num `div` com um `<p id>` ligado por `aria-describedby`; `error` põe `aria-invalid` e troca o texto de ajuda pelo erro (`text-red-700 dark:text-red-400`).

- [ ] **Step 1: Escrever os testes que falham**

`app/src/ui/fields.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { NumberInput } from './fields'

test('ajuda fica ligada ao campo', () => {
  render(<NumberInput label="Velocidade" value={15} onChange={() => {}} help="Gramas por hora." />)
  expect(screen.getByLabelText('Velocidade')).toHaveAccessibleDescription('Gramas por hora.')
  expect(screen.getByLabelText('Velocidade')).not.toHaveAttribute('aria-invalid')
})

test('erro troca a ajuda e marca o campo inválido', () => {
  render(<NumberInput label="Velocidade" value={0} onChange={() => {}} help="Gramas por hora." error="Use um número de 1 a 200." />)
  const input = screen.getByLabelText('Velocidade')
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('Use um número de 1 a 200.')
  expect(screen.queryByText('Gramas por hora.')).toBeNull()
})

test('sem ajuda nem erro nada muda', () => {
  render(<NumberInput label="Potência" value={150} onChange={() => {}} />)
  expect(screen.getByLabelText('Potência')).not.toHaveAttribute('aria-describedby')
})
```
Em `SettingsScreen.test.tsx` (usa `repo`, `SETTINGS_ID` e `db` já importados lá):
```tsx
test('preenchimento da estimativa: padrão 40, ajuda, erro fora de 5 a 100 e salva', async () => {
  render(<SettingsScreen />)
  const campo = await screen.findByLabelText('Preenchimento efetivo da estimativa (%)')
  expect(campo).toHaveValue('40')
  expect(campo).toHaveAccessibleDescription('Inclui paredes e preenchimento. Calibre comparando com peças que você já fatiou.')
  await userEvent.clear(campo)
  await userEvent.type(campo, '3')
  expect(campo).toHaveAttribute('aria-invalid', 'true')
  expect(campo).toHaveAccessibleDescription('Use um número de 5 a 100.')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  expect((await repo.settings.get(SETTINGS_ID))?.estimateFillPercent).toBeUndefined()
  expect(campo).toHaveFocus()
  await userEvent.clear(campo)
  await userEvent.type(campo, '55')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await vi.waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.estimateFillPercent).toBe(55))
})

test('velocidade média da impressora: padrão 15, erro com 0 e salva', async () => {
  render(<SettingsScreen />)
  const form = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  const campo = within(form).getByLabelText('Velocidade média (g/h)')
  expect(campo).toHaveValue('15')
  expect(campo).toHaveAccessibleDescription('Quantos gramas ela imprime por hora, em média. Serve para estimar o tempo de .stl e .obj.')
  await userEvent.clear(campo)
  await userEvent.type(campo, '0')
  expect(campo).toHaveAccessibleDescription('Use um número de 1 a 200.')
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  expect((await repo.printers.list()).find((p) => p.id === 'seed-printer-ad5x')?.gramsPerHour).toBeUndefined()
  await userEvent.clear(campo)
  await userEvent.type(campo, '22')
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => expect((await repo.printers.list()).find((p) => p.id === 'seed-printer-ad5x')?.gramsPerHour).toBe(22))
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run (em `app/`): `npx vitest run src/ui/fields.test.tsx src/settings/SettingsScreen.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implementar**

`fields.tsx`: importe `useId`; troque `NumberInput` por:
```tsx
export function NumberInput(props: { label: string; value: number; onChange: (n: number) => void; highlight?: boolean; id?: string; help?: string; error?: string }) {
  const [text, setText] = useState(String(props.value))
  const [seen, setSeen] = useState(props.value)
  const noteId = useId()
  if (seen !== props.value) {
    // Só ressincroniza quando o valor externo muda de fato (não apaga "4," enquanto digita).
    setSeen(props.value)
    if (toNumber(text) !== props.value) setText(String(props.value))
  }
  const note = props.error ?? props.help
  const field = (
    <Field label={props.label} highlight={props.highlight}>
      <input
        id={props.id}
        className={inputCls}
        inputMode="decimal"
        value={text}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        onChange={(e) => {
          setText(e.target.value)
          const n = toNumber(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(n)) props.onChange(n)
        }}
      />
    </Field>
  )
  if (!note) return field
  return (
    <div>
      {field}
      <p id={noteId} className={`mt-1 mb-0 text-[12.5px] ${props.error ? 'text-red-700 dark:text-red-400' : 'text-zinc-500'}`}>{note}</p>
    </div>
  )
}
```

`SettingsScreen.tsx`: importe `DEFAULT_FILL_PERCENT`, `DEFAULT_GRAMS_PER_HOUR` de `../quote/estimate`.
- `CostForm`: depois de "Estoque baixo abaixo de (g)":
```tsx
const fill = s.estimateFillPercent ?? DEFAULT_FILL_PERCENT
const fillOk = Number.isInteger(fill) && fill >= 5 && fill <= 100
...
<NumberInput
  id="estimate-fill"
  label="Preenchimento efetivo da estimativa (%)"
  value={fill}
  onChange={(estimateFillPercent) => set({ estimateFillPercent })}
  help="Inclui paredes e preenchimento. Calibre comparando com peças que você já fatiou."
  error={fillOk ? undefined : 'Use um número de 5 a 100.'}
/>
```
e no `onSubmit`, antes do `repo.settings.save(s)`: `if (!fillOk) { document.getElementById('estimate-fill')?.focus(); return }`. (Limitação aceita: se o campo for apagado, o `NumberInput` mantém o último valor válido.)
- `PrinterRow`: depois de "Manutenção por hora":
```tsx
const speed = p.gramsPerHour ?? DEFAULT_GRAMS_PER_HOUR
const speedOk = speed >= 1 && speed <= 200
...
<NumberInput
  id={`printer-gph-${p.id}`}
  label="Velocidade média (g/h)"
  value={speed}
  onChange={(gramsPerHour) => setP({ ...p, gramsPerHour })}
  help="Quantos gramas ela imprime por hora, em média. Serve para estimar o tempo de .stl e .obj."
  error={speedOk ? undefined : 'Use um número de 1 a 200.'}
/>
```
e no `onSubmit`: `if (!speedOk) { document.getElementById(`printer-gph-${p.id}`)?.focus(); return }` antes de salvar.

- [ ] **Step 4: Rodar e ver passar**

Run (em `app/`): `npx vitest run`, `npx tsc -b`, `npx oxlint`
Expected: verde.

- [ ] **Step 5: Commit**

```bash
git add app/src/ui/fields.tsx app/src/ui/fields.test.tsx app/src/settings
git commit -m "feat(settings): estimate fill percent and printer speed fields (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Verificação final

**Files:** nenhum arquivo novo (só ajustes de acabamento, se algo falhar).

- [ ] **Step 1: Suíte completa**

Run (em `app/`): `npx vitest run`, `npx oxlint`, `npx tsc -b`
Expected: tudo verde, zero avisos.

- [ ] **Step 2: Conferir a spec item a item**

Confirme com `git grep` / leitura que:
- os dois `input type=file` do orçamento (`QuickQuoteEditor`, `ItemEditor`) têm `multiple` e `accept=".gcode,.gco,.gx,.3mf,.stl,.obj"`;
- um único fatiado preenche direto (sem janela) e todo o resto abre a janela;
- `QuoteItem.estimated` entra em `buildQuoteRecord` e sai em `formFromQuote`; `legacyMirror` e `makeSnapshot` não o usam; o PDF (`app/src/share`) e o texto do WhatsApp não foram tocados (`git diff main -- app/src/share` vazio);
- orçamento congelado: o selo aparece (vem de `formFromQuote`) e o botão fica desativado (`fieldset disabled`); sem camada de arrastar;
- nenhum texto novo em caixa alta e nenhum ícone fora de `ui/icons.tsx`; `git diff main --stat` não inclui `app/.env.local`.

- [ ] **Step 3: Roteiro manual (app rodando com sessão)**

Escolher `.gcode` + `.stl` + um arquivo corrompido: 3 linhas, uma com selo, uma com erro; "Um item só" mostra "Nome do item"; trocar PLA por ABS reduz os gramas; "Adicionar ao orçamento" com "Fatiar no agente" em andamento; arrastar 3 arquivos no PC (1280 px) mostra "Solte para importar 3 arquivos"; editar o tempo tira o selo; Config e impressora mostram os campos novos. As capturas por largura (375, 768, 1280, claro e escuro) e o axe ficam com o `ux-ui` (validação) e o `qa-senior`, antes do PR.

- [ ] **Step 4: Commit (só se houve ajuste)**

```bash
git add -A app/src
git commit -m "chore(quote): final adjustments for multi-file import (MA1)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## Self-Review

**Cobertura da spec**
- Escolher vários (`multiple`, `accept`), arrastar no PC, um fatiado direto, resto abre a janela: Tarefa 5.
- Janela (nome, quantidade, filamento, peso e tempo, estados, remover, modo, "Nome do item", botões, "Adicionar" desativado): Tarefa 4; estados "Lendo…", erro e "Não deu para estimar": Tarefas 2 e 4.
- Adicionar (separados, um só somando por filamento × quantidade, orçamento vazio, `estimated`): Tarefa 3.
- Estimativa (volume, densidade por tipo, preenchimento, g/h, arredondamento, casos-limite, 3mf `not-sliced`): Tarefas 1 e 2.
- Selo, "Fatiar no agente" (item e linha, só com arquivo em memória e um arquivo de origem, não aparece em kit, selo sai ao editar ou ao receber o fatiamento, congelado): Tarefa 6. Selo fora do PDF/WhatsApp: Tarefa 8.
- Dados (`estimated`, `gramsPerHour`, `estimateFillPercent`, `normalizeQuote`/`buildQuoteRecord`/`duplicateQuote`/`projectFromQuote` sem quebrar): Tarefa 1. `normalizeQuote`, `duplicateQuote` e `projectFromQuote` espalham o item inteiro, então `estimated` passa sem mudança de código.
- Config e impressora com ajuda e erro: Tarefa 7.
- Regressão (um fatiado só, testes atuais): Tarefas 5 e 8.

**Ambiguidades resolvidas**
- Velocidade válida de 1 a 200 (a spec diz "maior que 0", a mensagem diz "de 1 a 200"): vale a mensagem.
- Um fatiado sem tempo nem peso na janela é erro de leitura ("Não consegui ler este arquivo."); um único arquivo fatiado direto no item continua mostrando o aviso de tempo não encontrado.
- A decisão 2 do Pedro exige que o job viva além da janela: a chave do job é o id da linha e o item criado herda esse id.
- O painel `ConnectedSlicePanel` sai do `QuickQuoteEditor` (continua nas peças de projeto); STL e 3MF cru passam a abrir a janela.
- A janela é uma `Modal` feita à mão (o jsdom não tem `showModal`).
- `agents` chega ao editor por prop (a tela já usa `useAgents`), para os testes do editor não dependerem do Supabase.
- Campo numérico apagado nas Config/impressora mantém o último valor válido (o `NumberInput` só dispara com número válido).

**Consistência de tipos**: `ImportRow`, `ImportMode`, `rowFromParsed`, `reestimateRow`, `withEstimateCleared`, `SliceState`, `useSliceJobs`, `SliceControl`, `ItemEditor.slice/sliceHint/onFiles` e `QuickQuoteEditor.agents` têm uma definição só e os mesmos nomes onde são usados. `ItemForm.estimated` nasce na Tarefa 1 e é lido nas Tarefas 3, 5 e 6.
