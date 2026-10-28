# Orçamento com vários itens — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um orçamento passa a ter vários itens, cada um com o seu valor (unitário e subtotal), e o total é a soma deles. Com 1 item, tudo fica como hoje.

**Architecture:**
- O orçamento ganha `items: QuoteItem[]`.
- Registros antigos são convertidos na leitura por `normalizeQuote`, sem migração de banco.
- Uma função pura nova, `calculateQuoteItems`, calcula o pedido com a fórmula atual e reparte o sugerido entre os itens na proporção do custo. O total final é a soma dos subtotais.
- A camada de formulário (`QuoteForm`) passa a ter uma lista de itens. A tela, o PDF, o WhatsApp, a lista de orçamentos e o "Criar projeto" leem os itens.

**Tech Stack:**
- React 19 + TypeScript + Vite;
- Tailwind v4 com o sistema "Placa PEI" (`DESIGN.md`);
- Dexie (IndexedDB) com sync no Supabase (`records.data` em JSON);
- Vitest + Testing Library (jsdom + fake-indexeddb);
- jsPDF.

Spec: `docs/superpowers/specs/2026-10-23-orcamento-itens.md`.

## Global Constraints
- Trabalhe em `app/`. Antes de cada commit rode `npx vitest run`, `npx oxlint` (zero avisos) e `npx tsc -b`. Tudo verde.
- Textos da interface em pt-BR, no tom atual. Siga o `DESIGN.md`:
  - sem CAIXA ALTA em rótulos e sem eyebrow;
  - ícones SVG de `app/src/ui/icons.tsx`;
  - primitivas de `app/src/ui/layout.tsx` e `app/src/ui/fields.tsx`;
  - números com a utility `num`.
- Com 1 item, a tela, o PDF e o WhatsApp ficam iguais aos de hoje. Os testes atuais desses casos devem continuar passando. Só ajuste um teste se o rótulo mudou de propósito, e explique.
- Dinheiro sempre em centavos inteiros (`number`). Horas em `number` (decimal).
- Não faça push nem merge. Faça commits pequenos neste branch (`feat/orcamento-itens`), terminando a mensagem com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Use TDD: escreva o teste, veja falhar, implemente, veja passar.

---

## File Structure
| Arquivo | Responsabilidade |
|---|---|
| `app/src/domain/types.ts` (modificar) | `QuoteItem`; `Quote.items`; campos antigos opcionais; `QuoteSnapshot.items`; `ItemBreakdown` e `QuoteItemsBreakdown` |
| `app/src/quote/items.ts` (novo) | `normalizeQuote`, `quoteTitle`, `newQuoteItem`, `itemDisplayName` |
| `app/src/calc/calculateQuoteItems.ts` (novo) | Cálculo do pedido com itens (puro) |
| `app/src/quote/form.ts` (modificar) | `QuoteForm` com `items: ItemForm[]`; `emptyForm`, `formFromQuote`, `buildItemsCalcInput`, `applyParsedSlice` por item |
| `app/src/quote/record.ts` (modificar) | `makeSnapshot`, `buildQuoteRecord`, `keepsPdf`, `duplicateQuote` com itens |
| `app/src/quote/priceLayers.ts` (modificar) | Aceitar totais do pedido |
| `app/src/quote/ItemEditor.tsx` (novo) | Bloco de edição de um item |
| `app/src/quote/QuickQuoteEditor.tsx`, `PricePlate.tsx`, `QuickQuoteScreen.tsx` (modificar) | Tela com itens |
| `app/src/share/whatsapp.ts`, `app/src/share/pdf.ts`, `app/src/quote/quoteService.ts` (modificar) | Itens no texto e no PDF |
| `app/src/quotes/QuotesScreen.tsx`, `app/src/quotes/filterQuotes.ts`, `app/src/project/record.ts` (modificar) | Lista, busca e "Criar projeto" |

---

### Task 1: Tipos e `normalizeQuote`

**Files:**
- Modify: `app/src/domain/types.ts`
- Create: `app/src/quote/items.ts`
- Test: `app/src/quote/items.test.ts`

**Interfaces:**
- Produces (em `types.ts`):
```ts
export interface QuoteItem {
  id: string
  name: string
  printerId: string
  printHours: number            // por unidade
  laborHours: number            // por unidade
  quantity: number              // >= 1
  materials: QuoteMaterial[]    // gramas por unidade
  unitPriceCents: number | null // null = usar o sugerido
}
export interface ItemBreakdown {
  itemId: string
  costCents: number           // custo do item × quantidade, com falha
  suggestedUnitCents: number
  unitPriceCents: number      // final (editado ou sugerido)
  subtotalCents: number       // unitPriceCents × quantity
}
// filament/energy/wear/labor = TOTAIS do pedido (somados e × quantidade, sem falha).
// unitCostCents = Σ costCents dos itens. finalPriceCents = Σ subtotalCents.
export interface QuoteItemsBreakdown extends CalcBreakdown { items: ItemBreakdown[] }
export interface SnapshotItem {
  itemId: string
  name: string
  printerName: string
  quantity: number
  materials: { label: string; grams: number; pricePerKgCents: number }[]
  costCents: number
  unitPriceCents: number
  subtotalCents: number
}
```
- `Quote`: acrescente `items?: QuoteItem[]`. Torne opcionais `quantity`, `printerId`, `printHours`, `laborHours`, `materials` e `finalPriceCents` (só registros antigos).
- `QuoteSnapshot`: acrescente `items?: SnapshotItem[]` e torne opcionais `printerName` e `materials`.
- Corrija os pontos que deixarem de compilar usando `normalizeQuote` (abaixo) ou `?? valor` no próprio ponto. As próximas tasks trocam a lógica.
- Produces (em `items.ts`):
```ts
export function normalizeQuote(q: Quote): Quote & { items: QuoteItem[] }
export function newQuoteItem(printerId: string, filamentId: string): QuoteItem
export function itemDisplayName(item: Pick<QuoteItem, 'name'>, index: number, fallback = ''): string
export function quoteTitle(q: Pick<Quote, 'description'> & { items: Pick<QuoteItem, 'name'>[] }): string
```

- [ ] **Step 1: Write the failing test** (`app/src/quote/items.test.ts`)
```ts
import { describe, expect, test } from 'vitest'
import type { Quote } from '../domain/types'
import { itemDisplayName, newQuoteItem, normalizeQuote, quoteTitle } from './items'

const legacy = {
  id: 'q1', updatedAt: '', deleted: false, customer: 'Ana', description: 'Vaso', channelId: 'c',
  quantity: 2, printerId: 'p', printHours: 1.5, laborHours: 0.5, materials: [{ filamentId: 'f', grams: 40 }],
  packagingCents: 200, shippingCents: 0, overrides: {}, finalPriceCents: 3001, status: 'draft',
  publicToken: 't', pdfUrl: null, snapshot: null, createdAt: '',
} as unknown as Quote

describe('normalizeQuote', () => {
  test('registro antigo vira 1 item com os mesmos valores', () => {
    const q = normalizeQuote(legacy)
    expect(q.items).toHaveLength(1)
    expect(q.items[0]).toMatchObject({ name: 'Vaso', printerId: 'p', printHours: 1.5, laborHours: 0.5, quantity: 2, materials: [{ filamentId: 'f', grams: 40 }] })
    expect(q.items[0].unitPriceCents).toBe(1501) // round(3001 / 2)
  })
  test('sem preço editado, unitPriceCents fica null', () => {
    expect(normalizeQuote({ ...legacy, finalPriceCents: null }).items[0].unitPriceCents).toBeNull()
  })
  test('registro novo com items fica como está', () => {
    const items = [newQuoteItem('p', 'f')]
    expect(normalizeQuote({ ...legacy, items }).items).toBe(items)
  })
  test('registro antigo sem materiais vira 1 item vazio', () => {
    const q = normalizeQuote({ ...legacy, materials: undefined, printerId: undefined } as unknown as Quote)
    expect(q.items[0]).toMatchObject({ printerId: '', materials: [], quantity: 2 })
  })
})

test('newQuoteItem cria item de 1 unidade com um filamento', () => {
  expect(newQuoteItem('p', 'f')).toMatchObject({ name: '', printerId: 'p', printHours: 0, laborHours: 0, quantity: 1, materials: [{ filamentId: 'f', grams: 0 }], unitPriceCents: null })
})

test('nomes e título', () => {
  expect(itemDisplayName({ name: '' }, 1)).toBe('Item 2')
  expect(itemDisplayName({ name: 'Pé' }, 0)).toBe('Pé')
  expect(quoteTitle({ description: 'Mesa', items: [{ name: 'Pé' }] })).toBe('Mesa')
  expect(quoteTitle({ description: '', items: [{ name: 'Pé' }, { name: 'Tampo' }, { name: '' }] })).toBe('Pé e mais 2 itens')
  expect(quoteTitle({ description: '', items: [{ name: 'Pé' }, { name: 'Tampo' }] })).toBe('Pé e mais 1 item')
  expect(quoteTitle({ description: '', items: [{ name: '' }] })).toBe('')
})
```

- [ ] **Step 2: Run** `npx vitest run src/quote/items.test.ts` → FAIL (módulo não existe).

- [ ] **Step 3: Implement**: os tipos acima em `types.ts`, e `app/src/quote/items.ts`:
```ts
import { newId } from '../domain/ids'
import type { Quote, QuoteItem } from '../domain/types'

export function newQuoteItem(printerId: string, filamentId: string): QuoteItem {
  return { id: newId(), name: '', printerId, printHours: 0, laborHours: 0, quantity: 1, materials: [{ filamentId, grams: 0 }], unitPriceCents: null }
}

/** Orçamentos gravados antes dos itens viram um orçamento de 1 item, sem mudar o valor. */
export function normalizeQuote(q: Quote): Quote & { items: QuoteItem[] } {
  if (q.items && q.items.length) return q as Quote & { items: QuoteItem[] }
  const quantity = Math.max(1, q.quantity ?? 1)
  const item: QuoteItem = {
    id: `${q.id}-item-1`,
    name: q.description ?? '',
    printerId: q.printerId ?? '',
    printHours: q.printHours ?? 0,
    laborHours: q.laborHours ?? 0,
    quantity,
    materials: q.materials ?? [],
    unitPriceCents: q.finalPriceCents != null ? Math.round(q.finalPriceCents / quantity) : null,
  }
  return { ...q, items: [item] }
}

export const itemDisplayName = (item: Pick<QuoteItem, 'name'>, index: number, fallback = '') =>
  item.name.trim() || fallback || `Item ${index + 1}`

export function quoteTitle(q: Pick<Quote, 'description'> & { items: Pick<QuoteItem, 'name'>[] }): string {
  if (q.description.trim()) return q.description.trim()
  const first = q.items[0]?.name.trim() ?? ''
  if (!first) return ''
  const rest = q.items.length - 1
  if (rest === 0) return first
  return `${first} e mais ${rest} ${rest === 1 ? 'item' : 'itens'}`
}
```

- [ ] **Step 4: Run** `npx vitest run src/quote/items.test.ts` → PASS. Depois `npx tsc -b`. Corrija os erros de tipo dos campos que viraram opcionais, sem mudar comportamento: nos leitores antigos, use `normalizeQuote(q).items[0]` ou `q.quantity ?? 1`. Rode `npx vitest run` (tudo verde) e `npx oxlint`.

- [ ] **Step 5: Commit** `feat(app): QuoteItem type and normalizeQuote for legacy quotes`

---

### Task 2: `calculateQuoteItems`

**Files:**
- Create: `app/src/calc/calculateQuoteItems.ts`
- Test: `app/src/calc/calculateQuoteItems.test.ts`

**Interfaces:**
- Consumes: `machineCost`/`MachineInput` (`app/src/calc/machineCost.ts`), `CalcError` (`calculateQuote.ts`), `QuoteItemsBreakdown` (Task 1).
- Produces:
```ts
export interface CalcItemsInput {
  items: { id: string; quantity: number; laborHours: number; machine: MachineInput; unitPriceCents: number | null }[]
  packagingCents: number
  shippingCents: number
  channel: { commissionPct: number; fixedFeeCents: number }
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
}
export function calculateQuoteItems(i: CalcItemsInput): QuoteItemsBreakdown
```

- [ ] **Step 1: Write the failing test** (`app/src/calc/calculateQuoteItems.test.ts`)
```ts
import { describe, expect, test } from 'vitest'
import { calculateQuote } from './calculateQuote'
import { calculateQuoteItems, type CalcItemsInput } from './calculateQuoteItems'

const printer = { powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50 }
const machine = (grams: number, hours: number) => ({ materials: [{ grams, pricePerKgCents: 10000 }], printHours: hours, printer, energyCentsPerKwh: 90 })
const base: Omit<CalcItemsInput, 'items'> = {
  packagingCents: 200, shippingCents: 0, channel: { commissionPct: 14, fixedFeeCents: 675 },
  laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60,
}

describe('calculateQuoteItems', () => {
  test('1 item: igual ao calculateQuote de hoje', () => {
    const r = calculateQuoteItems({ ...base, items: [{ id: 'a', quantity: 1, laborHours: 0, machine: machine(85, 4 + 20 / 60), unitPriceCents: null }] })
    const old = calculateQuote({ ...machine(85, 4 + 20 / 60), laborHours: 0, quantity: 1, packagingCents: 200, shippingCents: 0, channel: base.channel, laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60 })
    expect(r.finalPriceCents).toBe(old.finalPriceCents)
    expect(r.totalCostCents).toBe(old.totalCostCents)
    expect(r.profitCents).toBe(old.profitCents)
    expect(r.items[0].subtotalCents).toBe(old.finalPriceCents)
  })

  test('soma dos subtotais é o total e a divisão é proporcional ao custo', () => {
    const r = calculateQuoteItems({ ...base, items: [
      { id: 'a', quantity: 4, laborHours: 0, machine: machine(20, 1), unitPriceCents: null },
      { id: 'b', quantity: 1, laborHours: 0, machine: machine(120, 3), unitPriceCents: null },
    ] })
    expect(r.items.reduce((s, x) => s + x.subtotalCents, 0)).toBe(r.finalPriceCents)
    const [a, b] = r.items
    expect(a.subtotalCents / b.subtotalCents).toBeCloseTo(a.costCents / b.costCents, 1)
    expect(a.subtotalCents % 4).toBe(0) // unitário × 4
    expect(r.filamentCents).toBe(Math.round(20 * 10 * 4 + 120 * 10)) // totais do pedido
  })

  test('preço editado de um item muda o total e o lucro', () => {
    const items = [
      { id: 'a', quantity: 2, laborHours: 0, machine: machine(20, 1), unitPriceCents: null },
      { id: 'b', quantity: 1, laborHours: 0, machine: machine(50, 2), unitPriceCents: null },
    ]
    const sug = calculateQuoteItems({ ...base, items })
    const ed = calculateQuoteItems({ ...base, items: [{ ...items[0], unitPriceCents: 5000 }, items[1]] })
    expect(ed.items[0].unitPriceCents).toBe(5000)
    expect(ed.items[0].subtotalCents).toBe(10000)
    expect(ed.finalPriceCents).toBe(10000 + sug.items[1].subtotalCents)
    expect(ed.profitCents).toBeGreaterThan(sug.profitCents)
  })

  test('custo zero divide igualmente', () => {
    const z = { materials: [], printHours: 0, printer, energyCentsPerKwh: 90 }
    const r = calculateQuoteItems({ ...base, packagingCents: 1000, channel: { commissionPct: 0, fixedFeeCents: 0 }, marginPct: 0, items: [
      { id: 'a', quantity: 1, laborHours: 0, machine: z, unitPriceCents: null },
      { id: 'b', quantity: 1, laborHours: 0, machine: z, unitPriceCents: null },
    ] })
    expect(r.items.map((x) => x.subtotalCents)).toEqual([500, 500])
  })

  test('comissão de 100% é erro', () => {
    expect(() => calculateQuoteItems({ ...base, channel: { commissionPct: 100, fixedFeeCents: 0 }, items: [] })).toThrow()
  })
})
```

- [ ] **Step 2: Run** `npx vitest run src/calc/calculateQuoteItems.test.ts` → FAIL.

- [ ] **Step 3: Implement** `app/src/calc/calculateQuoteItems.ts`:
```ts
import type { QuoteItemsBreakdown } from '../domain/types'
import { CalcError } from './calculateQuote'
import { machineCost, type MachineInput } from './machineCost'

export interface CalcItemsInput {
  items: { id: string; quantity: number; laborHours: number; machine: MachineInput; unitPriceCents: number | null }[]
  packagingCents: number
  shippingCents: number
  channel: { commissionPct: number; fixedFeeCents: number }
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
}

export function calculateQuoteItems(i: CalcItemsInput): QuoteItemsBreakdown {
  if (i.channel.commissionPct >= 100) throw new CalcError('A comissão do canal precisa ser menor que 100%.')
  const failure = 1 + i.failureRatePct / 100
  let filament = 0, energy = 0, wear = 0, labor = 0
  const costs = i.items.map((it) => {
    const qty = Math.max(1, it.quantity)
    const c = machineCost(it.machine)
    const l = it.laborHours * i.laborCentsPerHour
    filament += c.filament * qty
    energy += c.energy * qty
    wear += c.wear * qty
    labor += l * qty
    return (c.filament + c.energy + c.wear + l) * failure * qty
  })
  const itemsCost = costs.reduce((s, c) => s + c, 0)
  const totalCost = itemsCost + i.packagingCents + i.shippingCents
  const suggested = (totalCost * (1 + i.marginPct / 100) + i.channel.fixedFeeCents) / (1 - i.channel.commissionPct / 100)

  const items = i.items.map((it, idx) => {
    const qty = Math.max(1, it.quantity)
    const share = itemsCost > 0 ? costs[idx] / itemsCost : 1 / i.items.length
    const suggestedUnitCents = Math.round((suggested * share) / qty)
    const unitPriceCents = it.unitPriceCents ?? suggestedUnitCents
    return { itemId: it.id, costCents: Math.round(costs[idx]), suggestedUnitCents, unitPriceCents, subtotalCents: unitPriceCents * qty }
  })

  const finalPrice = items.reduce((s, x) => s + x.subtotalCents, 0)
  const commission = (finalPrice * i.channel.commissionPct) / 100 + i.channel.fixedFeeCents
  const profit = finalPrice - totalCost - commission
  return {
    filamentCents: Math.round(filament),
    energyCents: Math.round(energy),
    wearCents: Math.round(wear),
    laborCents: Math.round(labor),
    unitCostCents: Math.round(itemsCost),
    totalCostCents: Math.round(totalCost),
    suggestedPriceCents: Math.round(suggested),
    finalPriceCents: finalPrice,
    commissionCents: Math.round(commission),
    profitCents: Math.round(profit),
    effectiveMarginPct: totalCost > 0 ? (profit / totalCost) * 100 : 0,
    items,
  }
}
```
Nota: com 1 item de quantidade 1, `round(suggested)` é igual ao `finalPriceCents` do `calculateQuote`. O primeiro teste confirma.

- [ ] **Step 4: Run** `npx vitest run src/calc/` → PASS, depois `npx tsc -b` e `npx oxlint`.

- [ ] **Step 5: Commit** `feat(app): calculateQuoteItems splits the order price across items`

---

### Task 3: Formulário e registro com itens (`form.ts`, `record.ts`, `quoteService.ts`)

**Files:**
- Modify: `app/src/quote/form.ts`, `app/src/quote/record.ts`, `app/src/quote/quoteService.ts`
- Test: `app/src/quote/form.test.ts`, `app/src/quote/record.test.ts` (ajustar e acrescentar)

**Interfaces:**
- Consumes: Task 1 (`normalizeQuote`, `newQuoteItem`), Task 2 (`calculateQuoteItems`, `CalcItemsInput`).
- Produces:
```ts
export interface ItemForm {
  id: string; name: string; printerId: string; hoursText: string; laborHours: number
  quantity: number; materials: QuoteMaterial[]; unitPriceCents: number | null
}
export interface QuoteForm {
  id: string | null; customer: string; description: string; channelId: string
  packagingCents: number; shippingCents: number; overrides: QuoteOverrides; items: ItemForm[]
}
export type MissingField = 'printerId' | 'hoursText' | 'materials'
export function emptyForm(ctx: QuoteContext): QuoteForm            // 1 item
export function emptyItem(ctx: QuoteContext): ItemForm
export function formFromQuote(q: Quote): QuoteForm                 // usa normalizeQuote
export function buildItemsCalcInput(form: QuoteForm, ctx: QuoteContext): CalcItemsInput | null
export function applyParsedSlice(form: QuoteForm, itemId: string, parsed: ParsedSlice, ctx: QuoteContext): { form: QuoteForm; missing: MissingField[] }
// record.ts
export function makeSnapshot(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown): QuoteSnapshot
export function buildQuoteRecord(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown, existing?: Quote, now?: string): Quote
export function duplicateQuote(q: Quote, now?: string): Quote      // ids novos nos itens
// quoteService.ts
export function saveQuote(form: QuoteForm, ctx: QuoteContext, breakdown: QuoteItemsBreakdown, existing?: Quote): Promise<Quote>
```

Regras:
- `buildItemsCalcInput` devolve `null` se o canal não existir ou se algum item tiver impressora inexistente.
  - Para cada item: `machine.materials` com `pricePerKgCents` do filamento (0 se não achar);
  - `printHours = parseHoursInput(hoursText) ?? 0`;
  - `printer` é o perfil da impressora do item;
  - `energyCentsPerKwh` vem das settings.
- `buildQuoteRecord` grava `items: QuoteItem[]`, com `printHours` vindo de `hoursText`, e **não** grava os campos antigos (`quantity`, `printerId`, `printHours`, `laborHours`, `materials`, `finalPriceCents`).
- `makeSnapshot` preenche `snapshot.items` (`SnapshotItem` com nome, impressora, quantidade, materiais com rótulo e preço/kg, custo, unitário e subtotal, vindos de `breakdown.items` pelo `itemId`) e guarda `breakdown` inteiro (`QuoteItemsBreakdown`).
- `keepsPdf(existing, form, breakdown)`: o PDF continua válido só se `customer` e `description` são iguais, e, para cada item, na mesma ordem, `name`, `quantity` e o subtotal do snapshot antigo são iguais aos novos. Se o snapshot antigo não tiver `items`, compare com `normalizeQuote(existing)`: quantidade do item 1 e `breakdown.finalPriceCents`.
- `duplicateQuote` normaliza e gera `id` novo para cada item.
- `quoteService.saveQuote` usa o novo breakdown. As partes de PDF e WhatsApp mudam na Task 6; por ora, passe `quantity` do primeiro item e `description: quoteTitle(normalizeQuote(q))` para manter compilando.

- [ ] **Step 1: Write failing tests**: ajuste os testes existentes de `form.test.ts`/`record.test.ts` para a forma com `items` e acrescente:
```ts
// form.test.ts
test('formFromQuote de um orçamento antigo vira 1 item', () => {
  const f = formFromQuote(legacyQuote) // fixture no estilo dos testes existentes, sem `items`
  expect(f.items).toHaveLength(1)
  expect(f.items[0]).toMatchObject({ printerId: legacyQuote.printerId, quantity: legacyQuote.quantity, hoursText: '4h20' })
})
test('buildItemsCalcInput monta um item por item do formulário', () => {
  const f = { ...emptyForm(ctx), items: [emptyItem(ctx), { ...emptyItem(ctx), quantity: 3, hoursText: '1h30' }] }
  const input = buildItemsCalcInput(f, ctx)!
  expect(input.items).toHaveLength(2)
  expect(input.items[1]).toMatchObject({ quantity: 3 })
  expect(input.items[1].machine.printHours).toBe(1.5)
})
test('applyParsedSlice só preenche o item indicado', () => {
  const f = { ...emptyForm(ctx), items: [emptyItem(ctx), emptyItem(ctx)] }
  const { form } = applyParsedSlice(f, f.items[1].id, { hours: 2, materials: [{ grams: 30 }], warnings: [] }, ctx)
  expect(form.items[0].hoursText).toBe('')
  expect(form.items[1].hoursText).toBe('2h00')
})
// record.test.ts
test('buildQuoteRecord grava items e snapshot.items, sem campos antigos', () => {
  const rec = buildQuoteRecord(form2Items, ctx, breakdown2Items)
  expect(rec.items).toHaveLength(2)
  expect(rec.snapshot!.items!.map((x) => x.subtotalCents)).toEqual(breakdown2Items.items.map((x) => x.subtotalCents))
  expect('quantity' in rec).toBe(false)
})
test('mudar a quantidade de um item invalida o PDF', () => { /* existing com pdfUrl; muda quantity do item 2 → pdfUrl null */ })
test('duplicateQuote gera ids novos nos itens', () => { /* ids dos itens diferentes dos originais */ })
```
Use os fixtures (`ctx` etc.) que já existem nesses arquivos de teste. Monte `breakdown2Items` com `calculateQuoteItems(buildItemsCalcInput(form2Items, ctx)!)`.

- [ ] **Step 2: Run** `npx vitest run src/quote/form.test.ts src/quote/record.test.ts` → FAIL.
- [ ] **Step 3: Implement** as regras acima.
- [ ] **Step 4: Run** os mesmos testes → PASS. A tela (`QuickQuoteEditor`) ainda usa os campos antigos: adapte-a **mínimo** para compilar e manter o comportamento de 1 item, lendo e escrevendo `form.items[0]` e trocando `calculateQuote` por `calculateQuoteItems(buildItemsCalcInput(...))`. A UI de vários itens é a Task 5. Depois `npx vitest run`, `npx tsc -b` e `npx oxlint`, todos verdes.
- [ ] **Step 5: Commit** `feat(app): quote form and record store a list of items`

---

### Task 4: Camadas de preço e placa com itens

**Files:**
- Modify: `app/src/quote/priceLayers.ts`, `app/src/quote/priceLayers.test.ts`, `app/src/quote/PricePlate.tsx`

**Interfaces:**
- Consumes: `QuoteItemsBreakdown` (Task 1/2).
- Produces: `priceLayers(b: CalcBreakdown, opts: { quantity: number; extrasCents: number })` com a **mesma assinatura**.
  - Para breakdowns de itens (filamento, energia e desgaste já são totais do pedido), chame com `quantity: 1`.
  - Para snapshots antigos (sem `items`), continue passando a quantidade do item 1.
  - Documente isso no JSDoc.
  - `PricePlate` recebe a prop nova `items: { name: string; quantity: number; subtotalCents: number }[]`.

- [ ] **Step 1: Write failing tests**
```ts
// priceLayers.test.ts
test('breakdown de itens (totais do pedido) usa quantity 1 e soma o total final', () => {
  const b = calculateQuoteItems({ /* 2 itens como no teste da Task 2 */ } as CalcItemsInput)
  const layers = priceLayers(b, { quantity: 1, extrasCents: 200 })
  expect(layers.reduce((s, l) => s + (l.cents > 0 ? l.cents : 0), 0)).toBe(b.finalPriceCents)
})
```
No teste de componente da placa (crie `app/src/quote/PricePlate.test.tsx` se não existir), com 2 itens a lista "Itens" mostra nome, `2×` e o subtotal formatado, e não há campo "Preço final". Com 1 item, a lista não aparece e o campo "Preço final" existe.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement**:
  - `PricePlate`: abaixo da mesa e do "Custo de produção", quando `items.length > 1`, mostre uma lista `<ul aria-label="Itens">` com uma linha por item (`{quantity}× {nome}` à esquerda e o subtotal com `num` à direita). Use as divisórias finas do mundo grafite (`border-[#46505A]`) e o texto em `#EEF0EC`/`#A9B1B8`.
  - Esconda o campo "Preço final" e o "Voltar ao preço sugerido" quando houver mais de 1 item.
  - Com 1 item, o campo edita o **unitário** desse item. O chamador converte: `unitPriceCents = round(valorDigitado / quantity)`.
- [ ] **Step 4: Run** `npx vitest run src/quote`, `npx tsc -b` e `npx oxlint` → verde.
- [ ] **Step 5: Commit** `feat(app): price plate shows order totals and the item list`

---

### Task 5: Tela de orçamento com vários itens

**Files:**
- Create: `app/src/quote/ItemEditor.tsx`, `app/src/quote/ItemEditor.test.tsx`
- Modify: `app/src/quote/QuickQuoteEditor.tsx`, `app/src/quote/QuickQuoteScreen.tsx`, `app/src/quote/QuickQuoteEditor.test.tsx`, `app/src/ui/icons.tsx` (só se faltar ícone)

**Interfaces:**
- Consumes: `ItemForm`, `emptyItem`, `applyParsedSlice(form, itemId, …)` (Task 3); `PricePlate` com `items` (Task 4); `itemDisplayName` (Task 1); `DurationInput` (`app/src/ui/DurationInput.tsx`); `MaterialsEditor` (`app/src/quote/MaterialsEditor.tsx`).
- Produces:
```tsx
export function ItemEditor(props: {
  item: ItemForm
  index: number
  ctx: QuoteContext
  single: boolean               // true quando é o único item: sem borda, título nem nome do item
  frozen: boolean
  breakdown: ItemBreakdown | null
  missing: MissingField[]
  onChange: (patch: Partial<ItemForm>) => void
  onRemove: (() => void) | null // null quando não pode remover
}): JSX.Element
```

Comportamento:
- **Com 1 item (`single`):**
  - os campos aparecem como hoje: impressora, tempo, quantidade, filamentos e a mão de obra dentro de "Ajustes deste orçamento";
  - o campo "Descrição" do cabeçalho continua sendo o nome que aparece no PDF e no WhatsApp;
  - não há bloco nem título de item.
- **Com 2 ou mais itens**, cada item é um bloco com:
  - borda fina `zinc-300`/`zinc-700` e título `h3` com o nome (`itemDisplayName`);
  - o campo "Nome do item";
  - impressora, tempo, quantidade, mão de obra (horas por unidade) e filamentos;
  - no rodapé, "Unitário" editável (`MoneyInput`) e "Subtotal" (`num`);
  - "Voltar ao preço sugerido" quando `unitPriceCents !== null`;
  - botão de remover com `aria-label="Remover {nome}"` e ícone `CloseIcon`.
- **Botão "Adicionar item"** (secundário, `PlusIcon`) no fim da lista: acrescenta `emptyItem(ctx)` e rola ou foca o nome do novo item.
- **O título da seção** passa de "A peça" para "Itens" quando há 2 ou mais.
- **O arquivo fatiado** preenche o item onde foi solto. No modo de 1 item, a zona fica onde está e preenche o item 1. Com vários, cada bloco tem o link compacto "Preencher com arquivo fatiado".
- **Validação e destaque** de campo faltando ficam por item: `missing` por `itemId`.
- **Orçamento congelado:** campos desativados, e os valores do item vêm de `snapshot.items` (unitário e subtotal).
- **Mão de obra:** com vários itens, sai de "Ajustes deste orçamento" e vai para cada item; com 1 item, continua nos ajustes, editando o item 1.

- [ ] **Step 1: Write failing tests** (`QuickQuoteEditor.test.tsx`, no estilo dos testes existentes):
```tsx
test('adicionar item mostra dois blocos com nome e o total soma os subtotais', async () => {
  // render do editor com ctx de teste; preencha o item 1 (tempo, gramas)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  expect(screen.getAllByRole('textbox', { name: 'Nome do item' })).toHaveLength(2)
  // preencha o item 2 e confira: stat-Preço sugerido === soma dos "Subtotal" exibidos
})
test('editar o unitário de um item muda o total', async () => { /* MoneyInput "Unitário" do item 2 → total muda */ })
test('remover item volta ao modo de 1 item', async () => { /* remove → não há "Nome do item"; "Preço final" volta */ })
test('com 1 item a tela é a de hoje', () => { /* não há "Nome do item" nem "Adicionar item" escondido; "Preço final" existe */ })
```
E em `ItemEditor.test.tsx`: renderiza com `single=false`, mostra "Unitário" e "Subtotal", e `onRemove` é chamado pelo botão "Remover {nome}".

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** o comportamento acima. Reaproveite os trechos atuais do `QuickQuoteEditor` (impressora, `DurationInput`, quantidade, `MaterialsEditor`) movendo-os para o `ItemEditor`. Mantenha os `data-testid` `stat-*` da placa.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc -b` e `npx oxlint` → verde. Os testes atuais de 1 item precisam continuar passando.
- [ ] **Step 5: Commit** `feat(app): quote editor with multiple items`

---

### Task 6: PDF e WhatsApp com itens

**Files:**
- Modify: `app/src/share/whatsapp.ts`, `app/src/share/whatsapp.test.ts`, `app/src/share/pdf.ts`, `app/src/share/pdf.test.ts`, `app/src/quote/quoteService.ts`

**Interfaces:**
- Produces:
```ts
export interface ShareItem { name: string; quantity: number; unitPriceCents: number; subtotalCents: number }
export interface ShareInfo {
  headerName: string; customer: string; description: string
  items: ShareItem[]          // pelo menos 1
  finalPriceCents: number; validityDays: number; pdfUrl: string | null
}
```
- `quoteService`: monta `items` a partir de `q.snapshot.items`, com fallback para `normalizeQuote(q)` mais o `breakdown` antigo (1 item com subtotal = `finalPriceCents`). Usa `description: quoteTitle(normalizeQuote(q))`.

Regras do texto:
- **1 item:** igual ao de hoje. O nome do item é `description || nome do item || 'Peça impressa em 3D'`, depois "Quantidade: N" e "Valor total".
- **Vários itens:**
```
Olá, Ana!
Segue o orçamento de PrintHub 3D:

• 4× Pé da mesa: R$ 40,00
• 1× Tampo: R$ 120,00
• Total: R$ 160,00
• Validade: 7 dias
```
- **PDF com vários itens:** no lugar das linhas "Descrição/Quantidade", uma tabela com cabeçalho "Item", "Qtd.", "Unitário" e "Subtotal".
  - Rótulos em cinza `#59616A`, valores em grafite e filetes `#C9CEC8` entre as linhas.
  - Nome longo quebra linha na coluna Item.
  - Depois vem a faixa do total como hoje.
  - A linha "Cliente" continua no bloco de dados, acima da tabela, e é omitida se vazia.
  - Se `description` existir, aparece como linha "Pedido" no bloco de dados.
  - Com 1 item, o layout fica como o de hoje.

- [ ] **Step 1: Write failing tests**:
  - **whatsapp:** texto com 2 itens exatamente como acima; 1 item com o texto atual.
  - **pdf:** o texto extraído (técnica do `pdf.test.ts` atual) contém "Qtd.", "Unitário", os nomes, "R$ 40,00" e o total; 1 item sem "Qtd."; nenhum "Custo" ou "Lucro".
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run src/share src/quote`, `npx tsc -b` e `npx oxlint` → verde.
- [ ] **Step 5: Commit** `feat(app): PDF and WhatsApp list quote items`

---

### Task 7: Lista de orçamentos, busca, "Criar projeto" e Comparar

**Files:**
- Modify: `app/src/quotes/QuotesScreen.tsx`, `app/src/quotes/filterQuotes.ts` (+ teste), `app/src/project/record.ts` (+ teste), `app/src/quote/QuickQuoteScreen.tsx` (palavras-chave do Comparar)

**Interfaces:**
- Consumes: `normalizeQuote`, `quoteTitle` (Task 1).
- Produces: `projectFromQuote(q: Quote, now?: string): Project` cria uma `Part` por item:
  - `name: itemDisplayName(item, i, q.description)`;
  - impressora, `printHours`, `quantity` e `materials` do item;
  - `reprints: 0`, `status: 'todo'`, `fileIds: []`.

  No projeto:
  - `laborHours = Σ item.laborHours × item.quantity`;
  - `finalPriceCents = q.snapshot?.breakdown.finalPriceCents ?? null`;
  - `name = quoteTitle(normalizeQuote(q)) || 'Projeto'`.

- [ ] **Step 1: Write failing tests**:
  - `projectFromQuote` com 2 itens gera 2 peças com as quantidades, e o preço é o total;
  - orçamento antigo gera 1 peça, igual ao de hoje;
  - `filterQuotes` encontra um orçamento pelo nome do item 2;
  - `QuotesScreen` mostra "Pé e mais 1 item" para um orçamento sem descrição e com 2 itens.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
  - A lista usa `quoteTitle(normalizeQuote(q)) || 'Sem descrição'` e o total do snapshot.
  - O Comparar usa `quoteTitle(...)` como palavras-chave padrão.
- [ ] **Step 4: Run** `npx vitest run`, `npx tsc -b` e `npx oxlint` → verde.
- [ ] **Step 5: Commit** `feat(app): quote list, search and projects use quote items`

---

### Task 8: Verificação final

- [ ] **Step 1:** Em `app/`, rode `npx vitest run`, `npx oxlint` e `npx tsc -b`, todos verdes. Rode também `npm run build`.
- [ ] **Step 2:** Revise o diff inteiro contra a spec, seção por seção. Liste qualquer requisito sem implementação.
- [ ] **Step 3:** Reporte ao orquestrador: arquivos alterados, testes novos e qualquer desvio da spec com o motivo.
