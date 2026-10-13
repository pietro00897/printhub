# Fase 1a — Orçamento Rápido: Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. **Regra do Pedro:** todo subagente despachado usa `model: "sonnet"`.

**Goal:** App instalável (Windows `.exe` + Android `.apk`) que gera um orçamento de impressão 3D em menos de 1 minuto (arquivo fatiado ou entrada manual → preço → comparação com Mercado Livre/Shopee → envio pelo WhatsApp/PDF), funcionando offline e sincronizando via Supabase.

**Architecture:** Um app React + TypeScript em `app/`, empacotado com Tauri (Windows) e Capacitor (Android). Os dados ficam no IndexedDB (Dexie) com flag `dirty` e sincronizam com uma tabela genérica `records` no Supabase (last-write-wins no servidor, pull por `synced_at`). O cálculo e o parser são funções puras. A pesquisa de mercado roda numa edge function Deno em `cloud/`. O link público do orçamento é um PDF num bucket público.

**Tech Stack:** Vite, React, TypeScript, Tailwind CSS v4, Vitest + Testing Library, Dexie + dexie-react-hooks + fake-indexeddb, react-router-dom (HashRouter), @supabase/supabase-js, fflate, jsPDF, Tauri 2 (+ plugin-opener), Capacitor (+ app-launcher), Supabase CLI, Deno 2, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-10-13-printhub-design.md`

## Global Constraints

- Todo texto de interface em **português (pt-BR)**. Moeda em BRL com `Intl.NumberFormat('pt-BR')`.
- Valores monetários **persistidos em centavos inteiros**. O cálculo usa ponto flutuante internamente e arredonda (`Math.round`) só nos campos de saída.
- Plataformas: **Windows (Tauri)** e **Android (Capacitor)**. Sem iOS.
- **Usuário único**, com login por e-mail e senha no Supabase.
- Node **22 LTS**, Deno **2.x**.
- **Nada bloqueia o orçamento:** parser de arquivo e marketplaces retornam resultado parcial + aviso, nunca exceção para a UI.
- Orçamento com `status !== 'draft'` é **congelado**: a UI mostra `snapshot` e desabilita edição.
- Comparação de mercado, PDF e link precisam de internet. Offline, o WhatsApp vai só com o texto.
- Toda entidade sincronizável tem `id: string`, `updatedAt: string (ISO)`, `deleted: boolean`.
- Comandos de app rodam em `app/`. Commits são feitos da raiz do repo.

## Estrutura de arquivos

```
app/
  src/
    domain/   types.ts, money.ts, ids.ts, duration.ts
    calc/     calculateQuote.ts, warnings.ts
    parser/   types.ts, gcode.ts, threemf.ts, parseSlicedFile.ts
    db/       db.ts, repo.ts, seeds.ts
    sync/     types.ts, syncEngine.ts, supabaseRemote.ts
    market/   marketClient.ts
    share/    whatsapp.ts, pdf.ts, upload.ts
    platform/ openExternal.ts
    cloud/    supabase.ts
    app/      useOnline.ts, session.ts, useSession.ts, SyncProvider.tsx, AppShell.tsx, LoginScreen.tsx
    ui/       fields.tsx
    quote/    form.ts, useQuoteContext.ts, MaterialsEditor.tsx, ResultPanel.tsx, QuickQuoteEditor.tsx,
              record.ts, quoteService.ts, MarketPanel.tsx, QuoteActions.tsx, QuickQuoteScreen.tsx
    quotes/   QuotesScreen.tsx
    filaments/FilamentsScreen.tsx
    settings/ SettingsScreen.tsx
    test/     setup.ts
  src-tauri/  (gerado na Task 16)
  android/    (gerado na Task 16)
cloud/
  supabase/
    migrations/20261013000000_records.sql
    functions/_shared/market/{types,stats,mercadolivre,shopee}.ts (+ *_test.ts)
    functions/market-search/index.ts
docs/setup.md, docs/release-checklist.md
.github/workflows/ci.yml, .github/workflows/release.yml
```

---

### Task 1: Scaffold do app

**Files:**
- Create: `app/` (template Vite react-ts), `app/src/test/setup.ts`, `app/src/App.test.tsx`, `app/.env.example`
- Modify: `app/vite.config.ts`, `app/package.json` (scripts), `app/src/index.css`, `app/src/App.tsx`, `app/src/main.tsx`, `app/eslint.config.js`, `app/src/vite-env.d.ts`
- Create: `.gitignore` (raiz)

**Interfaces:**
- Produces: `npm test` (Vitest, jsdom, jest-dom, fake-indexeddb carregados globalmente), `npm run build`, `npm run lint`.

- [ ] **Step 1: Gerar o projeto e instalar dependências de teste/estilo**

Run (na raiz do repo):
```bash
npm create vite@latest app -- --template react-ts
cd app
npm install
npm i -D vitest jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event fake-indexeddb tailwindcss @tailwindcss/vite
rm src/App.css src/assets/react.svg public/vite.svg
```

- [ ] **Step 2: Configurar Vite/Vitest**

`app/vite.config.ts`:
```ts
/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
})
```

`app/src/test/setup.ts`:
```ts
import '@testing-library/jest-dom/vitest'
import 'fake-indexeddb/auto'
```

Em `app/package.json`, adicione dentro de `"scripts"`:
```json
"test": "vitest run",
"test:watch": "vitest"
```

`app/src/index.css` (substituir todo o conteúdo):
```css
@import "tailwindcss";
```

`app/src/vite-env.d.ts` (substituir):
```ts
/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
```

`app/.env.example`:
```
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=sua-chave-anon-ou-publishable
```

Em `app/eslint.config.js`, dentro do objeto `rules` existente, adicione:
```js
'@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
```

`.gitignore` (raiz):
```
node_modules/
dist/
.env.local
app/src-tauri/target/
app/android/.gradle/
app/android/app/build/
app/android/build/
cloud/supabase/.temp/
```

- [ ] **Step 3: Escrever o teste de fumaça**

`app/src/App.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import App from './App'

test('renderiza o título', () => {
  render(<App />)
  expect(screen.getByRole('heading', { name: 'PrintHub' })).toBeInTheDocument()
})
```

- [ ] **Step 4: Substituir App e main**

`app/src/App.tsx`:
```tsx
export default function App() {
  return <h1 className="p-6 text-2xl font-bold">PrintHub</h1>
}
```

`app/src/main.tsx`:
```tsx
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
```

- [ ] **Step 5: Rodar testes, lint e build**

Run: `npm test && npm run lint && npm run build`
Expected: 1 teste PASS, lint sem erros, build gera `dist/`.

- [ ] **Step 6: Commit**

```bash
cd ..
git add .gitignore app
git commit -m "chore: scaffold do app (Vite, React, Tailwind, Vitest)"
```

---

### Task 2: Tipos de domínio, dinheiro e ids

**Files:**
- Create: `app/src/domain/types.ts`, `app/src/domain/money.ts`, `app/src/domain/ids.ts`
- Test: `app/src/domain/money.test.ts`

**Interfaces:**
- Produces:
  - Tipos: `Syncable`, `PrinterProfile`, `Filament`, `CostSettings`, `SalesChannel`, `QuoteMaterial`, `QuoteStatus`, `QuoteOverrides`, `QuoteSnapshot`, `Quote`, `CalcBreakdown`, `Listing`, `PriceSummary`, `MarketSource`, `MarketSourceResult`, `MarketSearch`, `STATUS_LABELS`
  - `formatBRL(cents: number): string`, `parseBRL(input: string): number | null`, `pricePerKgCents(pricePaidCents: number, spoolWeightG: number): number`
  - `newId(): string`, `nowIso(): string`

- [ ] **Step 1: Escrever os testes**

`app/src/domain/money.test.ts`:
```ts
import { describe, expect, test } from 'vitest'
import { formatBRL, parseBRL, pricePerKgCents } from './money'

const norm = (s: string) => s.replace(/\s/g, ' ')

describe('formatBRL', () => {
  test('formata centavos em reais', () => {
    expect(norm(formatBRL(123456))).toBe('R$ 1.234,56')
    expect(norm(formatBRL(5))).toBe('R$ 0,05')
  })
})

describe('parseBRL', () => {
  test.each([
    ['12,50', 1250],
    ['1.234,56', 123456],
    ['12.5', 1250],
    ['R$ 7', 700],
  ])('%s → %i', (input, cents) => expect(parseBRL(input)).toBe(cents))

  test('inválido vira null', () => {
    expect(parseBRL('abc')).toBeNull()
    expect(parseBRL('')).toBeNull()
  })
})

describe('pricePerKgCents', () => {
  test('converte preço do rolo para preço por kg', () => {
    expect(pricePerKgCents(12000, 1000)).toBe(12000)
    expect(pricePerKgCents(9000, 500)).toBe(18000)
  })
  test('peso zero retorna 0', () => expect(pricePerKgCents(100, 0)).toBe(0))
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/domain/money.test.ts`
Expected: FAIL (`Failed to resolve import "./money"`).

- [ ] **Step 3: Implementar**

`app/src/domain/money.ts`:
```ts
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function formatBRL(cents: number): string {
  return brl.format(Math.round(cents) / 100)
}

export function parseBRL(input: string): number | null {
  const cleaned = input.replace(/R\$|\s/g, '')
  if (!cleaned) return null
  const normalized = cleaned.includes(',') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned
  const value = Number(normalized)
  return Number.isFinite(value) ? Math.round(value * 100) : null
}

export function pricePerKgCents(pricePaidCents: number, spoolWeightG: number): number {
  return spoolWeightG > 0 ? (pricePaidCents / spoolWeightG) * 1000 : 0
}
```

`app/src/domain/ids.ts`:
```ts
export function newId(): string {
  return crypto.randomUUID()
}

export function nowIso(): string {
  return new Date().toISOString()
}
```

`app/src/domain/types.ts`:
```ts
export interface Syncable {
  id: string
  updatedAt: string
  deleted: boolean
}

export interface PrinterProfile extends Syncable {
  name: string
  powerW: number
  purchaseCents: number
  lifeHours: number
  maintenanceCentsPerHour: number
}

export interface Filament extends Syncable {
  brand: string
  type: string
  colorName: string
  colorHex: string
  pricePaidCents: number
  spoolWeightG: number
  archived: boolean
}

export interface CostSettings extends Syncable {
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
  packagingCents: number
  quoteValidityDays: number
  headerName: string
  headerContact: string
}

export interface SalesChannel extends Syncable {
  name: string
  commissionPct: number
  fixedFeeCents: number
}

export interface QuoteMaterial {
  filamentId: string
  grams: number
}

export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'rejected'

export const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  approved: 'Aprovado',
  rejected: 'Recusado',
}

export interface QuoteOverrides {
  failureRatePct?: number
  marginPct?: number
}

export interface CalcBreakdown {
  filamentCents: number
  energyCents: number
  wearCents: number
  laborCents: number
  unitCostCents: number
  totalCostCents: number
  suggestedPriceCents: number
  finalPriceCents: number
  commissionCents: number
  profitCents: number
  effectiveMarginPct: number
}

export interface QuoteSnapshot {
  breakdown: CalcBreakdown
  printerName: string
  channelName: string
  materials: { label: string; grams: number; pricePerKgCents: number }[]
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
}

export interface Quote extends Syncable {
  customer: string
  description: string
  quantity: number
  channelId: string
  printerId: string
  printHours: number
  laborHours: number
  packagingCents: number
  shippingCents: number
  materials: QuoteMaterial[]
  overrides: QuoteOverrides
  finalPriceCents: number | null
  status: QuoteStatus
  publicToken: string
  pdfUrl: string | null
  snapshot: QuoteSnapshot | null
  createdAt: string
}

export interface Listing {
  title: string
  priceCents: number
  url: string
  image?: string
}

export interface PriceSummary {
  minCents: number
  medianCents: number
  maxCents: number
  count: number
}

export type MarketSource = 'mercadolivre' | 'shopee'

export interface MarketSourceResult {
  source: MarketSource
  status: 'ok' | 'blocked' | 'error' | 'empty'
  summary: PriceSummary | null
  listings: Listing[]
  fallbackUrl: string
  message?: string
}

export interface MarketSearch extends Syncable {
  quoteId: string | null
  keywords: string
  createdAt: string
  results: MarketSourceResult[]
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run src/domain/money.test.ts`
Expected: PASS (todos).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain
git commit -m "feat(domain): tipos, formatação de BRL e ids"
```

---

### Task 3: Motor de cálculo e avisos

**Files:**
- Create: `app/src/calc/calculateQuote.ts`, `app/src/calc/warnings.ts`
- Test: `app/src/calc/calculateQuote.test.ts`, `app/src/calc/warnings.test.ts`

**Interfaces:**
- Consumes: `CalcBreakdown` (Task 2)
- Produces:
  - `interface CalcInput { materials: { grams: number; pricePerKgCents: number }[]; printHours: number; laborHours: number; quantity: number; packagingCents: number; shippingCents: number; printer: { powerW: number; purchaseCents: number; lifeHours: number; maintenanceCentsPerHour: number }; channel: { commissionPct: number; fixedFeeCents: number }; energyCentsPerKwh: number; laborCentsPerHour: number; failureRatePct: number; marginPct: number; finalPriceCents?: number | null }`
  - `class CalcError extends Error`
  - `calculateQuote(input: CalcInput): CalcBreakdown`
  - `type WarningCode`, `WARNING_LABELS: Record<WarningCode, string>`, `findWarnings(input: CalcInput, b: CalcBreakdown): WarningCode[]`

- [ ] **Step 1: Escrever os testes do cálculo**

`app/src/calc/calculateQuote.test.ts`:
```ts
import { describe, expect, test } from 'vitest'
import { CalcError, calculateQuote, type CalcInput } from './calculateQuote'

// Caso conferido à mão:
// filamento 100 g × R$120/kg = 1200 | energia 5 h × 0,15 kW × 90 = 67,5
// desgaste 5 × (300000/5000 + 50) = 550 | soma 1817,5 × 1,10 = 1999,25
// total 1999,25 + 200 = 2199,25 | sugerido 2199,25 × 1,6 = 3518,8
const base: CalcInput = {
  materials: [{ grams: 100, pricePerKgCents: 12000 }],
  printHours: 5,
  laborHours: 0,
  quantity: 1,
  packagingCents: 200,
  shippingCents: 0,
  printer: { powerW: 150, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50 },
  channel: { commissionPct: 0, fixedFeeCents: 0 },
  energyCentsPerKwh: 90,
  laborCentsPerHour: 2500,
  failureRatePct: 10,
  marginPct: 60,
}

describe('calculateQuote', () => {
  test('caso base, venda direta', () => {
    const b = calculateQuote(base)
    expect(b.filamentCents).toBe(1200)
    expect(b.energyCents).toBe(68)
    expect(b.wearCents).toBe(550)
    expect(b.laborCents).toBe(0)
    expect(b.unitCostCents).toBe(1999)
    expect(b.totalCostCents).toBe(2199)
    expect(b.suggestedPriceCents).toBe(3519)
    expect(b.finalPriceCents).toBe(3519)
    expect(b.commissionCents).toBe(0)
    expect(b.profitCents).toBe(1320)
    expect(b.effectiveMarginPct).toBeCloseTo(60.01, 2)
  })

  test('canal com comissão e taxa fixa mantém a margem', () => {
    const b = calculateQuote({ ...base, channel: { commissionPct: 14, fixedFeeCents: 675 } })
    // (3518,8 + 675) / 0,86 = 4876,51
    expect(b.suggestedPriceCents).toBe(4877)
    // 4877 × 0,14 + 675 = 1357,78
    expect(b.commissionCents).toBe(1358)
    expect(b.profitCents).toBe(1320)
  })

  test('multicolor soma os filamentos', () => {
    const b = calculateQuote({
      ...base,
      materials: [
        { grams: 50, pricePerKgCents: 12000 },
        { grams: 30, pricePerKgCents: 20000 },
      ],
    })
    expect(b.filamentCents).toBe(1200)
  })

  test('quantidade multiplica o custo unitário, não a embalagem', () => {
    const b = calculateQuote({ ...base, quantity: 3 })
    // 1999,25 × 3 + 200 = 6197,75
    expect(b.totalCostCents).toBe(6198)
  })

  test('mão de obra opcional entra no custo', () => {
    const b = calculateQuote({ ...base, laborHours: 0.5 })
    expect(b.laborCents).toBe(1250)
  })

  test('preço final manual recalcula o lucro', () => {
    const b = calculateQuote({ ...base, finalPriceCents: 5000 })
    expect(b.finalPriceCents).toBe(5000)
    expect(b.profitCents).toBe(2801)
  })

  test('comissão de 100% ou mais é inválida', () => {
    expect(() => calculateQuote({ ...base, channel: { commissionPct: 100, fixedFeeCents: 0 } })).toThrow(CalcError)
  })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/calc/calculateQuote.test.ts`
Expected: FAIL (`Failed to resolve import "./calculateQuote"`).

- [ ] **Step 3: Implementar o cálculo**

`app/src/calc/calculateQuote.ts`:
```ts
import type { CalcBreakdown } from '../domain/types'

export interface CalcInput {
  materials: { grams: number; pricePerKgCents: number }[]
  printHours: number
  laborHours: number
  quantity: number
  packagingCents: number
  shippingCents: number
  printer: { powerW: number; purchaseCents: number; lifeHours: number; maintenanceCentsPerHour: number }
  channel: { commissionPct: number; fixedFeeCents: number }
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
  finalPriceCents?: number | null
}

export class CalcError extends Error {}

export function calculateQuote(i: CalcInput): CalcBreakdown {
  if (i.channel.commissionPct >= 100) throw new CalcError('A comissão do canal precisa ser menor que 100%.')

  const filament = i.materials.reduce((sum, m) => sum + (m.grams * m.pricePerKgCents) / 1000, 0)
  const energy = i.printHours * (i.printer.powerW / 1000) * i.energyCentsPerKwh
  const wearPerHour = (i.printer.lifeHours > 0 ? i.printer.purchaseCents / i.printer.lifeHours : 0) + i.printer.maintenanceCentsPerHour
  const wear = i.printHours * wearPerHour
  const labor = i.laborHours * i.laborCentsPerHour

  const unitCost = (filament + energy + wear + labor) * (1 + i.failureRatePct / 100)
  const totalCost = unitCost * i.quantity + i.packagingCents + i.shippingCents
  const suggested = (totalCost * (1 + i.marginPct / 100) + i.channel.fixedFeeCents) / (1 - i.channel.commissionPct / 100)

  const finalPrice = i.finalPriceCents ?? Math.round(suggested)
  const commission = (finalPrice * i.channel.commissionPct) / 100 + i.channel.fixedFeeCents
  const profit = finalPrice - totalCost - commission

  return {
    filamentCents: Math.round(filament),
    energyCents: Math.round(energy),
    wearCents: Math.round(wear),
    laborCents: Math.round(labor),
    unitCostCents: Math.round(unitCost),
    totalCostCents: Math.round(totalCost),
    suggestedPriceCents: Math.round(suggested),
    finalPriceCents: finalPrice,
    commissionCents: Math.round(commission),
    profitCents: Math.round(profit),
    effectiveMarginPct: totalCost > 0 ? (profit / totalCost) * 100 : 0,
  }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run src/calc/calculateQuote.test.ts`
Expected: PASS (7 testes).

- [ ] **Step 5: Escrever os testes de avisos**

`app/src/calc/warnings.test.ts`:
```ts
import { expect, test } from 'vitest'
import { calculateQuote, type CalcInput } from './calculateQuote'
import { findWarnings } from './warnings'

const ok: CalcInput = {
  materials: [{ grams: 100, pricePerKgCents: 12000 }],
  printHours: 5, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
  printer: { powerW: 150, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50 },
  channel: { commissionPct: 0, fixedFeeCents: 0 },
  energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 10, marginPct: 60,
}
const warn = (i: CalcInput) => findWarnings(i, calculateQuote(i))

test('entrada normal não gera avisos', () => expect(warn(ok)).toEqual([]))
test('sem materiais', () => expect(warn({ ...ok, materials: [] })).toContain('no-materials'))
test('gramas zero', () => expect(warn({ ...ok, materials: [{ grams: 0, pricePerKgCents: 12000 }] })).toContain('zero-grams'))
test('preço do filamento zero', () => expect(warn({ ...ok, materials: [{ grams: 10, pricePerKgCents: 0 }] })).toContain('zero-filament-price'))
test('tempo zero', () => expect(warn({ ...ok, printHours: 0 })).toContain('zero-hours'))
test('impressão longa', () => expect(warn({ ...ok, printHours: 201 })).toContain('long-print'))
test('prejuízo', () => expect(warn({ ...ok, finalPriceCents: 100 })).toContain('negative-margin'))
```

- [ ] **Step 6: Rodar e ver falhar**

Run: `npx vitest run src/calc/warnings.test.ts`
Expected: FAIL (`Failed to resolve import "./warnings"`).

- [ ] **Step 7: Implementar os avisos**

`app/src/calc/warnings.ts`:
```ts
import type { CalcBreakdown } from '../domain/types'
import type { CalcInput } from './calculateQuote'

export type WarningCode = 'no-materials' | 'zero-grams' | 'zero-filament-price' | 'zero-hours' | 'long-print' | 'negative-margin'

export const WARNING_LABELS: Record<WarningCode, string> = {
  'no-materials': 'Nenhum filamento informado.',
  'zero-grams': 'Há filamento com 0 g.',
  'zero-filament-price': 'Há filamento sem preço cadastrado.',
  'zero-hours': 'Tempo de impressão zerado.',
  'long-print': 'Impressão com mais de 200 h: confira o tempo.',
  'negative-margin': 'Com esse preço você tem prejuízo.',
}

export function findWarnings(i: CalcInput, b: CalcBreakdown): WarningCode[] {
  const w: WarningCode[] = []
  if (i.materials.length === 0) w.push('no-materials')
  if (i.materials.some((m) => m.grams <= 0)) w.push('zero-grams')
  if (i.materials.some((m) => m.pricePerKgCents <= 0)) w.push('zero-filament-price')
  if (i.printHours <= 0) w.push('zero-hours')
  if (i.printHours > 200) w.push('long-print')
  if (b.profitCents < 0) w.push('negative-margin')
  return w
}
```

- [ ] **Step 8: Rodar e ver passar**

Run: `npx vitest run src/calc`
Expected: PASS (14 testes).

- [ ] **Step 9: Commit**

```bash
git add app/src/calc
git commit -m "feat(calc): motor de cálculo de orçamento e avisos"
```

---

### Task 4: Duração e parser de G-code (texto)

**Files:**
- Create: `app/src/domain/duration.ts`, `app/src/parser/types.ts`, `app/src/parser/gcode.ts`
- Test: `app/src/domain/duration.test.ts`, `app/src/parser/gcode.test.ts`

**Interfaces:**
- Produces:
  - `parseDurationToHours(text: string): number | undefined`, `parseHoursInput(text: string): number | undefined`, `formatHours(hours: number): string`
  - `interface ParsedMaterial { grams?: number; type?: string; colorHex?: string }`
  - `interface ParsedSlice { hours?: number; materials: ParsedMaterial[]; printerModel?: string; warnings: string[] }`
  - `PARSE_WARNING_LABELS: Record<string, string>`
  - `parseGcodeText(text: string): ParsedSlice`, `gramsFromMeters(meters: number): number`

- [ ] **Step 1: Escrever os testes de duração**

`app/src/domain/duration.test.ts`:
```ts
import { expect, test } from 'vitest'
import { formatHours, parseDurationToHours, parseHoursInput } from './duration'

test('parseDurationToHours', () => {
  expect(parseDurationToHours('4h 20m 5s')).toBeCloseTo(4.3347, 3)
  expect(parseDurationToHours('1d 2h 3m 4s')).toBeCloseTo(26.0511, 3)
  expect(parseDurationToHours('35m')).toBeCloseTo(0.5833, 3)
  expect(parseDurationToHours('sem tempo')).toBeUndefined()
})

test.each([
  ['4h20', 4 + 20 / 60],
  ['4h', 4],
  ['4h 20m', 4 + 20 / 60],
  ['4:30', 4.5],
  ['4,5', 4.5],
  ['4.5', 4.5],
  ['20m', 20 / 60],
])('parseHoursInput(%s)', (input, hours) => expect(parseHoursInput(input)).toBeCloseTo(hours, 5))

test('parseHoursInput inválido', () => {
  expect(parseHoursInput('')).toBeUndefined()
  expect(parseHoursInput('abc')).toBeUndefined()
})

test('formatHours', () => {
  expect(formatHours(4 + 20 / 60)).toBe('4h20')
  expect(formatHours(0.5)).toBe('0h30')
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/domain/duration.test.ts`
Expected: FAIL (`Failed to resolve import "./duration"`).

- [ ] **Step 3: Implementar duração**

`app/src/domain/duration.ts`:
```ts
export function parseDurationToHours(text: string): number | undefined {
  let total = 0
  let found = false
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])\b/g)) {
    found = true
    const v = Number(m[1])
    total += m[2] === 'd' ? v * 24 : m[2] === 'h' ? v : m[2] === 'm' ? v / 60 : v / 3600
  }
  return found ? total : undefined
}

export function parseHoursInput(text: string): number | undefined {
  const t = text.trim().toLowerCase().replace(',', '.')
  if (!t) return undefined
  const hm = /^(\d+)\s*h\s*(\d{1,2})?\s*m?$/.exec(t)
  if (hm) return Number(hm[1]) + (hm[2] ? Number(hm[2]) / 60 : 0)
  const colon = /^(\d+):(\d{1,2})$/.exec(t)
  if (colon) return Number(colon[1]) + Number(colon[2]) / 60
  const n = Number(t)
  if (Number.isFinite(n) && n >= 0) return n
  return parseDurationToHours(t)
}

export function formatHours(hours: number): string {
  const totalMin = Math.round(hours * 60)
  return `${Math.floor(totalMin / 60)}h${String(totalMin % 60).padStart(2, '0')}`
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run src/domain/duration.test.ts`
Expected: PASS.

- [ ] **Step 5: Escrever os testes do parser de G-code**

`app/src/parser/gcode.test.ts`:
```ts
import { describe, expect, test } from 'vitest'
import { gramsFromMeters, parseGcodeText } from './gcode'

const ORCA_AD5X = `; HEADER_BLOCK_START
; generated by Orca-Flashforge
; model printing time: 4h 10m 3s; total estimated time: 4h 20m 5s
; HEADER_BLOCK_END
G28
; filament used [mm] = 4120.33, 0.00, 1500.10, 0.00
; filament used [g] = 12.34, 0.00, 4.50, 0.00
; total filament used [g] = 16.84
; filament_type = PLA;PLA;PETG;PLA
; filament_colour = #FFFFFF;#000000;#FF0000;#00FF00
; printer_model = Flashforge AD5X
`

const ORCA_OLD = `; estimated printing time (normal mode) = 1h 5m 0s
; filament used [g] = 20.5
; filament_type = PLA
; filament_colour = #112233
; printer_settings_id = "Elegoo Neptune 4 Pro 0.4 nozzle"
`

const CURA = `;FLAVOR:Marlin
;TIME:15600
;Filament used: 1.5m
;TARGET_MACHINE.NAME:Elegoo Neptune 4 Pro
G28
`

describe('parseGcodeText', () => {
  test('Orca/Flash Studio multicolor ignora slots não usados', () => {
    const r = parseGcodeText(ORCA_AD5X)
    expect(r.hours).toBeCloseTo(4 + 20 / 60 + 5 / 3600, 4)
    expect(r.materials).toEqual([
      { grams: 12.34, type: 'PLA', colorHex: '#FFFFFF' },
      { grams: 4.5, type: 'PETG', colorHex: '#FF0000' },
    ])
    expect(r.printerModel).toBe('Flashforge AD5X')
    expect(r.warnings).toEqual([])
  })

  test('Orca antigo e printer_settings_id com aspas', () => {
    const r = parseGcodeText(ORCA_OLD)
    expect(r.hours).toBeCloseTo(1 + 5 / 60, 4)
    expect(r.materials).toEqual([{ grams: 20.5, type: 'PLA', colorHex: '#112233' }])
    expect(r.printerModel).toBe('Elegoo Neptune 4 Pro 0.4 nozzle')
  })

  test('Cura: segundos e metros convertidos em gramas com aviso', () => {
    const r = parseGcodeText(CURA)
    expect(r.hours).toBeCloseTo(15600 / 3600, 4)
    expect(r.materials[0].grams).toBeCloseTo(gramsFromMeters(1.5), 2)
    expect(r.printerModel).toBe('Elegoo Neptune 4 Pro')
    expect(r.warnings).toContain('grams-estimated-from-length')
  })

  test('arquivo sem metadados retorna avisos, sem exceção', () => {
    const r = parseGcodeText('G28\nG1 X10\n')
    expect(r.hours).toBeUndefined()
    expect(r.materials).toEqual([])
    expect(r.warnings).toEqual(['hours-not-found', 'grams-not-found'])
  })
})

test('gramsFromMeters: 1 m de PLA 1,75 mm ≈ 2,98 g', () => {
  expect(gramsFromMeters(1)).toBeCloseTo(2.98, 2)
})
```

- [ ] **Step 6: Rodar e ver falhar**

Run: `npx vitest run src/parser/gcode.test.ts`
Expected: FAIL (`Failed to resolve import "./gcode"`).

- [ ] **Step 7: Implementar tipos e parser**

`app/src/parser/types.ts`:
```ts
export interface ParsedMaterial {
  grams?: number
  type?: string
  colorHex?: string
}

export interface ParsedSlice {
  hours?: number
  materials: ParsedMaterial[]
  printerModel?: string
  warnings: string[]
}

export const PARSE_WARNING_LABELS: Record<string, string> = {
  'hours-not-found': 'Não encontrei o tempo de impressão no arquivo: preencha à mão.',
  'grams-not-found': 'Não encontrei o peso do filamento no arquivo: preencha à mão.',
  'grams-estimated-from-length': 'Peso estimado a partir do comprimento (PLA 1,75 mm): confira.',
  'not-sliced': 'Este 3MF não está fatiado. Fatie antes ou preencha à mão.',
  'unsupported-format': 'Formato não suportado. Use .gcode, .3mf ou .gx.',
  'corrupt-file': 'Não consegui abrir o arquivo.',
}
```

`app/src/parser/gcode.ts`:
```ts
import { parseDurationToHours } from '../domain/duration'
import type { ParsedMaterial, ParsedSlice } from './types'

const PLA_DENSITY_G_CM3 = 1.24
const DIAMETER_MM = 1.75

export function gramsFromMeters(meters: number): number {
  const areaMm2 = Math.PI * (DIAMETER_MM / 2) ** 2
  return meters * areaMm2 * PLA_DENSITY_G_CM3
}

function lastMatch(text: string, re: RegExp): string | undefined {
  let result: string | undefined
  for (const m of text.matchAll(re)) result = m[1].trim()
  return result
}

function splitList(value: string | undefined, sep: string): string[] {
  return value ? value.split(sep).map((s) => s.trim()) : []
}

export function parseGcodeText(text: string): ParsedSlice {
  const warnings: string[] = []

  const orcaTime =
    lastMatch(text, /total estimated time:\s*([^;\r\n]+)/g) ??
    lastMatch(text, /;\s*estimated printing time \(normal mode\)\s*=\s*([^\r\n]+)/g)
  const curaSeconds = lastMatch(text, /^;TIME:(\d+)/gm)
  let hours = orcaTime ? parseDurationToHours(orcaTime) : curaSeconds ? Number(curaSeconds) / 3600 : undefined

  let materials: ParsedMaterial[] = []
  const grams = splitList(lastMatch(text, /;\s*filament used \[g\]\s*=\s*([^\r\n]+)/g), ',').map(Number)
  if (grams.length && grams.every(Number.isFinite)) {
    const types = splitList(lastMatch(text, /;\s*filament_type\s*=\s*([^\r\n]+)/g), ';')
    const colors = splitList(lastMatch(text, /;\s*filament_colou?r\s*=\s*([^\r\n]+)/g), ';')
    materials = grams
      .map((g, i) => ({ grams: g, type: types[i] || undefined, colorHex: colors[i] || undefined }))
      .filter((m) => m.grams > 0)
  } else {
    const meters = splitList(lastMatch(text, /^;Filament used:\s*([^\r\n]+)/gm), ',').map((s) => parseFloat(s))
    if (meters.length && meters.every(Number.isFinite)) {
      materials = meters.filter((m) => m > 0).map((m) => ({ grams: Math.round(gramsFromMeters(m) * 100) / 100 }))
      warnings.push('grams-estimated-from-length')
    }
  }

  const printerModel = (
    lastMatch(text, /;\s*printer_model\s*=\s*([^\r\n]+)/g) ??
    lastMatch(text, /^;TARGET_MACHINE\.NAME:([^\r\n]+)/gm) ??
    lastMatch(text, /;\s*printer_settings_id\s*=\s*([^\r\n]+)/g)
  )?.replace(/^"|"$/g, '')

  if (hours === undefined || !Number.isFinite(hours)) {
    hours = undefined
    warnings.push('hours-not-found')
  }
  if (!materials.length) warnings.push('grams-not-found')

  return { hours, materials, printerModel, warnings }
}
```

- [ ] **Step 8: Rodar e ver passar**

Run: `npx vitest run src/parser/gcode.test.ts src/domain/duration.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add app/src/domain/duration.ts app/src/domain/duration.test.ts app/src/parser
git commit -m "feat(parser): leitura de G-code (Orca/Flash Studio/Cura) e durações"
```

---

### Task 5: 3MF, GX e `parseSlicedFile`

**Files:**
- Create: `app/src/parser/threemf.ts`, `app/src/parser/parseSlicedFile.ts`
- Test: `app/src/parser/threemf.test.ts`, `app/src/parser/parseSlicedFile.test.ts`

**Interfaces:**
- Consumes: `parseGcodeText`, `ParsedSlice`, `ParsedMaterial` (Task 4)
- Produces: `parse3mf(bytes: Uint8Array): ParsedSlice`, `parseSlicedFile(file: File): Promise<ParsedSlice>`

- [ ] **Step 1: Instalar fflate**

Run: `npm i fflate`

- [ ] **Step 2: Escrever os testes de 3MF**

`app/src/parser/threemf.test.ts`:
```ts
import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { parse3mf } from './threemf'

const SLICE_INFO = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <plate>
    <metadata key="index" value="1"/>
    <metadata key="prediction" value="3600"/>
    <filament id="1" type="PLA" color="#FFFFFF" used_m="3.4" used_g="10.5"/>
    <filament id="2" type="PLA" color="#000000" used_m="0" used_g="0"/>
  </plate>
  <plate>
    <metadata key="index" value="2"/>
    <metadata key="prediction" value="1800"/>
    <filament id="1" type="PLA" color="#FFFFFF" used_m="1.0" used_g="2.5"/>
  </plate>
</config>`

test('lê slice_info.config somando placas', () => {
  const zip = zipSync({
    'Metadata/slice_info.config': strToU8(SLICE_INFO),
    'Metadata/project_settings.config': strToU8(JSON.stringify({ printer_model: 'Flashforge AD5X' })),
  })
  const r = parse3mf(zip)
  expect(r.hours).toBeCloseTo(1.5, 5)
  expect(r.materials).toEqual([{ grams: 13, type: 'PLA', colorHex: '#FFFFFF' }])
  expect(r.printerModel).toBe('Flashforge AD5X')
  expect(r.warnings).toEqual([])
})

test('usa o gcode embutido quando não há slice_info', () => {
  const zip = zipSync({ 'Metadata/plate_1.gcode': strToU8('; total estimated time: 2h 0m 0s\n; filament used [g] = 7.0\n') })
  const r = parse3mf(zip)
  expect(r.hours).toBe(2)
  expect(r.materials).toEqual([{ grams: 7, type: undefined, colorHex: undefined }])
})

test('3MF só com modelo avisa que não está fatiado', () => {
  const r = parse3mf(zipSync({ '3D/3dmodel.model': strToU8('<model/>') }))
  expect(r.warnings).toEqual(['not-sliced'])
})

test('bytes inválidos viram corrupt-file', () => {
  expect(parse3mf(new Uint8Array([1, 2, 3])).warnings).toEqual(['corrupt-file'])
})
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run src/parser/threemf.test.ts`
Expected: FAIL (`Failed to resolve import "./threemf"`).

- [ ] **Step 4: Implementar 3MF**

`app/src/parser/threemf.ts`:
```ts
import { strFromU8, unzipSync } from 'fflate'
import { parseGcodeText } from './gcode'
import type { ParsedMaterial, ParsedSlice } from './types'

function readPrinterModel(files: Record<string, Uint8Array>): string | undefined {
  const raw = files['Metadata/project_settings.config']
  if (!raw) return undefined
  try {
    const json = JSON.parse(strFromU8(raw)) as { printer_model?: unknown }
    return typeof json.printer_model === 'string' ? json.printer_model : undefined
  } catch {
    return undefined
  }
}

export function parse3mf(bytes: Uint8Array): ParsedSlice {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    return { materials: [], warnings: ['corrupt-file'] }
  }

  const info = files['Metadata/slice_info.config']
  if (info) {
    const doc = new DOMParser().parseFromString(strFromU8(info), 'application/xml')
    let seconds = 0
    let hasTime = false
    const byId = new Map<string, ParsedMaterial>()
    for (const plate of Array.from(doc.getElementsByTagName('plate'))) {
      for (const md of Array.from(plate.getElementsByTagName('metadata'))) {
        if (md.getAttribute('key') === 'prediction') {
          seconds += Number(md.getAttribute('value') ?? 0)
          hasTime = true
        }
      }
      for (const f of Array.from(plate.getElementsByTagName('filament'))) {
        const id = f.getAttribute('id') ?? String(byId.size + 1)
        const prev = byId.get(id)
        byId.set(id, {
          grams: Math.round(((prev?.grams ?? 0) + Number(f.getAttribute('used_g') ?? 0)) * 100) / 100,
          type: f.getAttribute('type') ?? undefined,
          colorHex: f.getAttribute('color') ?? undefined,
        })
      }
    }
    const materials = [...byId.values()].filter((m) => (m.grams ?? 0) > 0)
    const warnings: string[] = []
    if (!hasTime) warnings.push('hours-not-found')
    if (!materials.length) warnings.push('grams-not-found')
    return { hours: hasTime ? seconds / 3600 : undefined, materials, printerModel: readPrinterModel(files), warnings }
  }

  const gcodeName = Object.keys(files).find((n) => /^Metadata\/plate_\d+\.gcode$/.test(n))
  if (gcodeName) return parseGcodeText(strFromU8(files[gcodeName]))

  return { materials: [], warnings: ['not-sliced'] }
}
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run src/parser/threemf.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 6: Escrever os testes do despachante**

`app/src/parser/parseSlicedFile.test.ts`:
```ts
import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { parseSlicedFile } from './parseSlicedFile'

const GCODE = '; total estimated time: 1h 0m 0s\n; filament used [g] = 5.0\n'

test('.gcode', async () => {
  const r = await parseSlicedFile(new File([GCODE], 'peca.gcode'))
  expect(r.hours).toBe(1)
  expect(r.materials[0].grams).toBe(5)
})

test('.gcode.3mf', async () => {
  const zip = zipSync({ 'Metadata/plate_1.gcode': strToU8(GCODE) })
  const r = await parseSlicedFile(new File([zip], 'peca.gcode.3mf'))
  expect(r.hours).toBe(1)
})

test('.gx com cabeçalho binário antes do gcode', async () => {
  const header = new Uint8Array([0x78, 0x67, 0x63, 0x6f, 0x64, 0x65, 0x00, 0xff, 0x3b, 0x00])
  const r = await parseSlicedFile(new File([header, GCODE], 'peca.gx'))
  expect(r.hours).toBe(1)
})

test('arquivo grande lê só começo e fim', async () => {
  const middle = 'G1 X1 Y1\n'.repeat(200_000)
  const r = await parseSlicedFile(new File(['; total estimated time: 3h 0m 0s\n', middle, '; filament used [g] = 9.0\n'], 'grande.gcode'))
  expect(r.hours).toBe(3)
  expect(r.materials[0].grams).toBe(9)
})

test('formato desconhecido', async () => {
  const r = await parseSlicedFile(new File(['x'], 'modelo.stl'))
  expect(r.warnings).toEqual(['unsupported-format'])
})
```

- [ ] **Step 7: Rodar e ver falhar**

Run: `npx vitest run src/parser/parseSlicedFile.test.ts`
Expected: FAIL (`Failed to resolve import "./parseSlicedFile"`).

- [ ] **Step 8: Implementar o despachante**

`app/src/parser/parseSlicedFile.ts`:
```ts
import { parseGcodeText } from './gcode'
import { parse3mf } from './threemf'
import type { ParsedSlice } from './types'

const HEAD_BYTES = 512 * 1024
const TAIL_BYTES = 512 * 1024

function readBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

async function readHeadAndTail(file: Blob, encoding: string): Promise<string> {
  const decoder = new TextDecoder(encoding)
  if (file.size <= HEAD_BYTES + TAIL_BYTES) return decoder.decode(await readBytes(file))
  const head = decoder.decode(await readBytes(file.slice(0, HEAD_BYTES)))
  const tail = decoder.decode(await readBytes(file.slice(file.size - TAIL_BYTES)))
  return `${head}\n${tail}`
}

export async function parseSlicedFile(file: File): Promise<ParsedSlice> {
  const name = file.name.toLowerCase()
  try {
    if (name.endsWith('.3mf')) return parse3mf(new Uint8Array(await readBytes(file)))
    if (name.endsWith('.gcode') || name.endsWith('.gco')) return parseGcodeText(await readHeadAndTail(file, 'utf-8'))
    // .gx (FlashPrint): cabeçalho binário com miniatura seguido de G-code em texto
    if (name.endsWith('.gx')) return parseGcodeText(await readHeadAndTail(file, 'latin1'))
  } catch {
    return { materials: [], warnings: ['corrupt-file'] }
  }
  return { materials: [], warnings: ['unsupported-format'] }
}
```

- [ ] **Step 9: Rodar e ver passar**

Run: `npx vitest run src/parser`
Expected: PASS (todos os testes do parser).

- [ ] **Step 10: Commit**

```bash
git add app/package.json app/package-lock.json app/src/parser
git commit -m "feat(parser): 3MF, .gx e leitura de arquivo fatiado"
```

> Quando o Pedro enviar arquivos reais (Flash Studio/AD5X e o fatiador da Neptune), copie para `app/src/parser/__fixtures__/` e adicione um teste por arquivo com os valores que o fatiador mostra na tela.

---

### Task 6: Banco local (Dexie), repositórios e dados iniciais

**Files:**
- Create: `app/src/db/db.ts`, `app/src/db/repo.ts`, `app/src/db/seeds.ts`
- Test: `app/src/db/repo.test.ts`, `app/src/db/seeds.test.ts`

**Interfaces:**
- Consumes: tipos de domínio, `nowIso` (Task 2)
- Produces:
  - `type Stored<T> = T & { dirty: 0 | 1 }`, `KINDS`, `type Kind`, `class PrintHubDB` (tabelas `printers, filaments, channels, settings, quotes, marketSearches, meta`), singleton `db`
  - `interface Repo<T> { list(): Promise<T[]>; get(id: string): Promise<T | undefined>; save(e: T): Promise<T>; remove(id: string): Promise<void> }`
  - `createRepo<T extends Syncable>(table): Repo<T>`, `repos(db)`, singleton `repo`
  - `SEED_PRINTERS`, `SEED_CHANNELS`, `SEED_FILAMENTS`, `SEED_SETTINGS`, `SETTINGS_ID = 'singleton'`, `ensureSeeds(db): Promise<void>`

- [ ] **Step 1: Instalar Dexie**

Run: `npm i dexie dexie-react-hooks`

- [ ] **Step 2: Escrever os testes do repositório**

`app/src/db/repo.test.ts`:
```ts
import { beforeEach, expect, test } from 'vitest'
import type { Filament } from '../domain/types'
import { PrintHubDB } from './db'
import { repos } from './repo'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

const filament = (id: string): Filament => ({
  id, brand: 'Voolt', type: 'PLA', colorName: 'Azul', colorHex: '#0000FF',
  pricePaidCents: 12000, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false,
})

test('save marca dirty e atualiza updatedAt', async () => {
  const r = repos(db)
  const saved = await r.filaments.save(filament('f1'))
  expect(saved.updatedAt).not.toBe('')
  expect(saved).not.toHaveProperty('dirty')
  expect((await db.filaments.get('f1'))?.dirty).toBe(1)
})

test('list e get ignoram removidos', async () => {
  const r = repos(db)
  await r.filaments.save(filament('f1'))
  await r.filaments.save(filament('f2'))
  await r.filaments.remove('f1')
  expect((await r.filaments.list()).map((f) => f.id)).toEqual(['f2'])
  expect(await r.filaments.get('f1')).toBeUndefined()
  const raw = await db.filaments.get('f1')
  expect(raw?.deleted).toBe(true)
  expect(raw?.dirty).toBe(1)
})
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run src/db/repo.test.ts`
Expected: FAIL (`Failed to resolve import "./db"`).

- [ ] **Step 4: Implementar banco e repositório**

`app/src/db/db.ts`:
```ts
import Dexie, { type Table } from 'dexie'
import type { CostSettings, Filament, MarketSearch, PrinterProfile, Quote, SalesChannel } from '../domain/types'

export type Stored<T> = T & { dirty: 0 | 1 }

export const KINDS = ['printers', 'filaments', 'channels', 'settings', 'quotes', 'marketSearches'] as const
export type Kind = (typeof KINDS)[number]

export class PrintHubDB extends Dexie {
  printers!: Table<Stored<PrinterProfile>, string>
  filaments!: Table<Stored<Filament>, string>
  channels!: Table<Stored<SalesChannel>, string>
  settings!: Table<Stored<CostSettings>, string>
  quotes!: Table<Stored<Quote>, string>
  marketSearches!: Table<Stored<MarketSearch>, string>
  meta!: Table<{ key: string; value: string }, string>

  constructor(name = 'printhub') {
    super(name)
    const syncable = 'id, updatedAt, dirty'
    this.version(1).stores({
      printers: syncable,
      filaments: syncable,
      channels: syncable,
      settings: syncable,
      quotes: `${syncable}, status, createdAt`,
      marketSearches: `${syncable}, quoteId`,
      meta: 'key',
    })
  }
}

export const db = new PrintHubDB()
```

`app/src/db/repo.ts`:
```ts
import type { Table } from 'dexie'
import { nowIso } from '../domain/ids'
import type { Syncable } from '../domain/types'
import { db as defaultDb, type PrintHubDB, type Stored } from './db'

export interface Repo<T extends Syncable> {
  list(): Promise<T[]>
  get(id: string): Promise<T | undefined>
  save(entity: T): Promise<T>
  remove(id: string): Promise<void>
}

function strip<T>(record: Stored<T>): T {
  const { dirty: _dirty, ...rest } = record
  return rest as T
}

export function createRepo<T extends Syncable>(table: Table<Stored<T>, string>): Repo<T> {
  return {
    async list() {
      return (await table.toArray()).filter((r) => !r.deleted).map(strip)
    },
    async get(id) {
      const r = await table.get(id)
      return r && !r.deleted ? strip(r) : undefined
    },
    async save(entity) {
      const record = { ...entity, updatedAt: nowIso(), dirty: 1 } as Stored<T>
      await table.put(record)
      return strip(record)
    },
    async remove(id) {
      const r = await table.get(id)
      if (r) await table.put({ ...r, deleted: true, updatedAt: nowIso(), dirty: 1 })
    },
  }
}

export function repos(db: PrintHubDB) {
  return {
    printers: createRepo(db.printers),
    filaments: createRepo(db.filaments),
    channels: createRepo(db.channels),
    settings: createRepo(db.settings),
    quotes: createRepo(db.quotes),
    marketSearches: createRepo(db.marketSearches),
  }
}

export const repo = repos(defaultDb)
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run src/db/repo.test.ts`
Expected: PASS.

- [ ] **Step 6: Escrever os testes de seeds**

`app/src/db/seeds.test.ts`:
```ts
import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from './db'
import { repos } from './repo'
import { SEED_CHANNELS, SEED_PRINTERS, ensureSeeds } from './seeds'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

test('cria dados iniciais limpos (não sobem na sync)', async () => {
  await ensureSeeds(db)
  expect(await db.printers.count()).toBe(SEED_PRINTERS.length)
  expect(await db.channels.count()).toBe(SEED_CHANNELS.length)
  expect((await db.settings.get('singleton'))?.dirty).toBe(0)
  expect(await db.printers.where('dirty').equals(1).count()).toBe(0)
})

test('é idempotente e não ressuscita itens removidos', async () => {
  await ensureSeeds(db)
  await repos(db).printers.remove(SEED_PRINTERS[0].id)
  await ensureSeeds(db)
  expect(await db.printers.count()).toBe(SEED_PRINTERS.length)
  expect((await repos(db).printers.list()).length).toBe(SEED_PRINTERS.length - 1)
})
```

- [ ] **Step 7: Rodar e ver falhar**

Run: `npx vitest run src/db/seeds.test.ts`
Expected: FAIL (`Failed to resolve import "./seeds"`).

- [ ] **Step 8: Implementar seeds**

`app/src/db/seeds.ts`:
```ts
import type { Table } from 'dexie'
import type { CostSettings, Filament, PrinterProfile, SalesChannel, Syncable } from '../domain/types'
import type { PrintHubDB, Stored } from './db'

// Data antiga: qualquer edição real (local ou vinda da nuvem) sempre vence o seed.
const EPOCH = '1970-01-01T00:00:00.000Z'
export const SETTINGS_ID = 'singleton'

export const SEED_PRINTERS: PrinterProfile[] = [
  { id: 'seed-printer-ad5x', name: 'Flashforge AD5X', powerW: 120, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50, updatedAt: EPOCH, deleted: false },
  { id: 'seed-printer-n4pro', name: 'Elegoo Neptune 4 Pro', powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50, updatedAt: EPOCH, deleted: false },
]

// Taxas de referência: o Pedro deve conferir em Config, porque os marketplaces mudam as regras.
export const SEED_CHANNELS: SalesChannel[] = [
  { id: 'seed-channel-direct', name: 'Venda direta', commissionPct: 0, fixedFeeCents: 0, updatedAt: EPOCH, deleted: false },
  { id: 'seed-channel-ml', name: 'Mercado Livre (Clássico)', commissionPct: 14, fixedFeeCents: 675, updatedAt: EPOCH, deleted: false },
  { id: 'seed-channel-shopee', name: 'Shopee', commissionPct: 20, fixedFeeCents: 400, updatedAt: EPOCH, deleted: false },
]

export const SEED_FILAMENTS: Filament[] = [
  { id: 'seed-filament-pla', brand: 'Genérico', type: 'PLA', colorName: 'Preto', colorHex: '#000000', pricePaidCents: 10000, spoolWeightG: 1000, archived: false, updatedAt: EPOCH, deleted: false },
]

export const SEED_SETTINGS: CostSettings = {
  id: SETTINGS_ID, energyCentsPerKwh: 90, laborCentsPerHour: 2500, failureRatePct: 10, marginPct: 60,
  packagingCents: 200, quoteValidityDays: 7, headerName: 'PrintHub 3D', headerContact: '',
  updatedAt: EPOCH, deleted: false,
}

async function seedTable<T extends Syncable>(table: Table<Stored<T>, string>, items: T[]) {
  for (const item of items) {
    if (!(await table.get(item.id))) await table.put({ ...item, dirty: 0 } as Stored<T>)
  }
}

export async function ensureSeeds(db: PrintHubDB): Promise<void> {
  await db.transaction('rw', [db.printers, db.channels, db.filaments, db.settings], async () => {
    await seedTable(db.printers, SEED_PRINTERS)
    await seedTable(db.channels, SEED_CHANNELS)
    await seedTable(db.filaments, SEED_FILAMENTS)
    await seedTable(db.settings, [SEED_SETTINGS])
  })
}
```

- [ ] **Step 9: Rodar e ver passar**

Run: `npx vitest run src/db`
Expected: PASS (4 testes).

- [ ] **Step 10: Commit**

```bash
git add app/package.json app/package-lock.json app/src/db
git commit -m "feat(db): banco local Dexie, repositórios e dados iniciais"
```

---

### Task 7: Esquema Supabase e guia de configuração

**Files:**
- Create: `cloud/supabase/` (via `supabase init`), `cloud/supabase/migrations/20261013000000_records.sql`, `docs/setup.md`

**Interfaces:**
- Produces (Postgres): tabela `public.records(owner_id uuid, kind text, id text, data jsonb, updated_at timestamptz, deleted boolean, synced_at timestamptz)`, função `public.push_records(items jsonb) returns void`, bucket público `quote-pdfs` com escrita restrita a `<auth.uid()>/...`.

- [ ] **Step 1: Iniciar o projeto Supabase local**

Run (na raiz do repo):
```bash
mkdir cloud
cd cloud
npx supabase init
```
Expected: cria `cloud/supabase/config.toml`. Responda "N" para as configurações de VS Code/IntelliJ, se perguntado.

- [ ] **Step 2: Escrever a migração**

`cloud/supabase/migrations/20261013000000_records.sql`:
```sql
-- Documentos sincronizados do app (um registro por entidade).
create table public.records (
  owner_id   uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text        not null,
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null,
  deleted    boolean     not null default false,
  synced_at  timestamptz not null default clock_timestamp(),
  primary key (owner_id, kind, id)
);

create index records_owner_synced on public.records (owner_id, synced_at);

alter table public.records enable row level security;

create policy "dono lê e escreve os próprios registros" on public.records
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

-- Upsert em lote: só substitui quando o updated_at recebido é mais novo (vence o mais recente).
create or replace function public.push_records(items jsonb)
returns void
language sql
security invoker
as $$
  insert into public.records (owner_id, kind, id, data, updated_at, deleted, synced_at)
  select auth.uid(),
         i ->> 'kind',
         i ->> 'id',
         i -> 'data',
         (i ->> 'updated_at')::timestamptz,
         coalesce((i ->> 'deleted')::boolean, false),
         clock_timestamp()
  from jsonb_array_elements(items) as i
  on conflict (owner_id, kind, id) do update
    set data = excluded.data,
        updated_at = excluded.updated_at,
        deleted = excluded.deleted,
        synced_at = clock_timestamp()
    where public.records.updated_at < excluded.updated_at;
$$;

-- PDFs de orçamento: leitura pública pela URL, escrita só na pasta do próprio usuário.
insert into storage.buckets (id, name, public) values ('quote-pdfs', 'quote-pdfs', true)
on conflict (id) do nothing;

create policy "pdf: inserir na própria pasta" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'quote-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "pdf: ver a própria pasta" on storage.objects
  for select to authenticated
  using (bucket_id = 'quote-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "pdf: atualizar a própria pasta" on storage.objects
  for update to authenticated
  using (bucket_id = 'quote-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
```

- [ ] **Step 3: Escrever o guia de configuração**

`docs/setup.md`:
````markdown
# Configuração do PrintHub

## 1. Supabase (uma vez)
1. Crie um projeto gratuito em https://supabase.com (região São Paulo).
2. Em **Authentication → Users → Add user**, crie seu usuário com e-mail e senha.
3. Em **Project Settings → API**, copie a **Project URL** e a chave **anon/publishable**.
4. Na raiz do repositório:
   ```bash
   cd cloud
   npx supabase login
   npx supabase link --project-ref SEU_PROJECT_REF
   npx supabase db push
   ```

## 2. App
Crie `app/.env.local` a partir de `app/.env.example`, com a URL e a chave do passo 1.3.

## 3. Mercado Livre (pesquisa de preço)
1. Crie um app em https://developers.mercadolivre.com.br/devcenter (qualquer URL de redirect serve, ex. `https://localhost`).
2. Copie o **Client ID** e o **Client Secret**.
3. Na pasta `cloud`:
   ```bash
   npx supabase secrets set ML_CLIENT_ID=SEU_ID ML_CLIENT_SECRET=SEU_SECRET
   npx supabase functions deploy market-search
   ```

## 4. GitHub Actions (builds de release)
```bash
gh secret set VITE_SUPABASE_URL
gh secret set VITE_SUPABASE_ANON_KEY
```
````

- [ ] **Step 4: Aplicar no projeto real** *(precisa do Pedro: login no Supabase)*

Run: os comandos da seção 1 de `docs/setup.md`.
Expected: `npx supabase db push` termina com "Finished supabase db push".

- [ ] **Step 5: Verificar no SQL Editor do Supabase**

Run:
```sql
select relrowsecurity from pg_class where relname = 'records';
select id, public from storage.buckets where id = 'quote-pdfs';
```
Expected: `true` e uma linha `quote-pdfs | true`.

- [ ] **Step 6: Commit**

```bash
cd ..
git add cloud docs/setup.md
git commit -m "feat(cloud): tabela records, push_records e bucket de PDFs"
```

---

### Task 8: Motor de sincronização

**Files:**
- Create: `app/src/sync/types.ts`, `app/src/sync/syncEngine.ts`, `app/src/sync/supabaseRemote.ts`
- Test: `app/src/sync/syncEngine.test.ts`

**Interfaces:**
- Consumes: `PrintHubDB`, `KINDS`, `Stored`, `repos` (Task 6); SQL `records`/`push_records` (Task 7)
- Produces:
  - `interface RemoteRecord { kind: string; id: string; data: unknown; updated_at: string; deleted: boolean; synced_at: string }`
  - `type PushItem = Omit<RemoteRecord, 'synced_at'>`
  - `interface RemoteStore { push(items: PushItem[]): Promise<void>; pullSince(cursor: string | null, limit: number): Promise<RemoteRecord[]> }`
  - `syncOnce(db: PrintHubDB, remote: RemoteStore, pageSize?: number): Promise<{ pushed: number; pulled: number }>`
  - `createSupabaseRemote(client: SupabaseClient): RemoteStore`

- [ ] **Step 1: Instalar supabase-js**

Run: `npm i @supabase/supabase-js`

- [ ] **Step 2: Escrever os testes**

`app/src/sync/syncEngine.test.ts`:
```ts
import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import type { Filament } from '../domain/types'
import { syncOnce } from './syncEngine'
import type { PushItem, RemoteRecord, RemoteStore } from './types'

// Imita o comportamento de push_records + select por synced_at.
class FakeRemote implements RemoteStore {
  rows = new Map<string, RemoteRecord>()
  private clock = 0
  async push(items: PushItem[]) {
    for (const i of items) {
      const key = `${i.kind}/${i.id}`
      const existing = this.rows.get(key)
      if (!existing || Date.parse(existing.updated_at) < Date.parse(i.updated_at)) {
        this.rows.set(key, { ...i, synced_at: new Date(Date.UTC(2026, 0, 1) + ++this.clock).toISOString() })
      }
    }
  }
  async pullSince(cursor: string | null, limit: number) {
    return [...this.rows.values()]
      .filter((r) => !cursor || Date.parse(r.synced_at) > Date.parse(cursor))
      .sort((a, b) => Date.parse(a.synced_at) - Date.parse(b.synced_at))
      .slice(0, limit)
  }
}

const fil = (id: string, updatedAt: string, brand = 'Voolt'): Filament & { dirty: 0 | 1 } => ({
  id, brand, type: 'PLA', colorName: 'Azul', colorHex: '#0000FF', pricePaidCents: 12000,
  spoolWeightG: 1000, archived: false, updatedAt, deleted: false, dirty: 1,
})

let a: PrintHubDB, b: PrintHubDB, remote: FakeRemote
beforeEach(() => {
  a = new PrintHubDB(`a-${crypto.randomUUID()}`)
  b = new PrintHubDB(`b-${crypto.randomUUID()}`)
  remote = new FakeRemote()
})

test('envia registros sujos e limpa a flag', async () => {
  await repos(a).filaments.save(fil('f1', ''))
  const r = await syncOnce(a, remote)
  expect(r.pushed).toBe(1)
  expect((await a.filaments.get('f1'))?.dirty).toBe(0)
  expect(remote.rows.has('filaments/f1')).toBe(true)
})

test('outro aparelho recebe o registro', async () => {
  await repos(a).filaments.save(fil('f1', ''))
  await syncOnce(a, remote)
  const r = await syncOnce(b, remote)
  expect(r.pulled).toBe(1)
  expect((await repos(b).filaments.get('f1'))?.brand).toBe('Voolt')
})

test('remoto mais novo vence edição local mais antiga', async () => {
  await remote.push([{ kind: 'filaments', id: 'f1', data: fil('f1', '2026-02-01T00:00:00.000Z', 'Remoto'), updated_at: '2026-02-01T00:00:00.000Z', deleted: false }])
  await a.filaments.put(fil('f1', '2026-01-01T00:00:00.000Z', 'Local'))
  await syncOnce(a, remote)
  const local = await a.filaments.get('f1')
  expect(local?.brand).toBe('Remoto')
  expect(local?.dirty).toBe(0)
})

test('local mais novo vence remoto mais antigo', async () => {
  await remote.push([{ kind: 'filaments', id: 'f1', data: fil('f1', '2026-01-01T00:00:00.000Z', 'Remoto'), updated_at: '2026-01-01T00:00:00.000Z', deleted: false }])
  await a.filaments.put(fil('f1', '2026-03-01T00:00:00.000Z', 'Local'))
  await syncOnce(a, remote)
  expect((await a.filaments.get('f1'))?.brand).toBe('Local')
  expect((remote.rows.get('filaments/f1')?.data as Filament).brand).toBe('Local')
})

test('exclusão se propaga', async () => {
  await repos(a).filaments.save(fil('f1', ''))
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  await repos(a).filaments.remove('f1')
  await syncOnce(a, remote)
  await syncOnce(b, remote)
  expect(await repos(b).filaments.list()).toEqual([])
})

test('paginação traz tudo e guarda o cursor', async () => {
  for (const id of ['f1', 'f2', 'f3']) await repos(a).filaments.save(fil(id, ''))
  await syncOnce(a, remote)
  const r = await syncOnce(b, remote, 2)
  expect(r.pulled).toBe(3)
  expect((await b.meta.get('lastSyncedAt'))?.value).toBeTruthy()
  expect((await syncOnce(b, remote, 2)).pulled).toBe(0)
})
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run src/sync/syncEngine.test.ts`
Expected: FAIL (`Failed to resolve import "./syncEngine"`).

- [ ] **Step 4: Implementar**

`app/src/sync/types.ts`:
```ts
export interface RemoteRecord {
  kind: string
  id: string
  data: unknown
  updated_at: string
  deleted: boolean
  synced_at: string
}

export type PushItem = Omit<RemoteRecord, 'synced_at'>

export interface RemoteStore {
  push(items: PushItem[]): Promise<void>
  pullSince(cursor: string | null, limit: number): Promise<RemoteRecord[]>
}
```

`app/src/sync/syncEngine.ts`:
```ts
import type { Table } from 'dexie'
import { KINDS, type PrintHubDB, type Stored } from '../db/db'
import type { Syncable } from '../domain/types'
import type { RemoteStore } from './types'

const CURSOR_KEY = 'lastSyncedAt'
const isNewer = (a: string, b: string) => Date.parse(a) > Date.parse(b)

export async function syncOnce(db: PrintHubDB, remote: RemoteStore, pageSize = 1000): Promise<{ pushed: number; pulled: number }> {
  let pushed = 0
  let pulled = 0

  for (const kind of KINDS) {
    const table = db.table(kind) as Table<Stored<Syncable>, string>
    const dirty = await table.where('dirty').equals(1).toArray()
    if (!dirty.length) continue
    await remote.push(
      dirty.map(({ dirty: _dirty, ...data }) => ({ kind, id: data.id, data, updated_at: data.updatedAt, deleted: data.deleted })),
    )
    await db.transaction('rw', table, async () => {
      for (const rec of dirty) {
        const current = await table.get(rec.id)
        if (current && current.updatedAt === rec.updatedAt) await table.update(rec.id, { dirty: 0 })
      }
    })
    pushed += dirty.length
  }

  let cursor = (await db.meta.get(CURSOR_KEY))?.value ?? null
  for (;;) {
    const page = await remote.pullSince(cursor, pageSize)
    for (const r of page) {
      if (!(KINDS as readonly string[]).includes(r.kind)) continue
      const table = db.table(r.kind) as Table<Stored<Syncable>, string>
      const local = await table.get(r.id)
      if (!local || isNewer(r.updated_at, local.updatedAt)) {
        await table.put({
          ...(r.data as Syncable),
          id: r.id,
          updatedAt: new Date(r.updated_at).toISOString(),
          deleted: r.deleted,
          dirty: 0,
        })
        pulled++
      }
    }
    if (page.length) {
      cursor = page[page.length - 1].synced_at
      await db.meta.put({ key: CURSOR_KEY, value: cursor })
    }
    if (page.length < pageSize) break
  }

  return { pushed, pulled }
}
```

`app/src/sync/supabaseRemote.ts`:
```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import type { RemoteRecord, RemoteStore } from './types'

export function createSupabaseRemote(client: SupabaseClient): RemoteStore {
  return {
    async push(items) {
      if (!items.length) return
      const { error } = await client.rpc('push_records', { items })
      if (error) throw error
    },
    async pullSince(cursor, limit) {
      let query = client
        .from('records')
        .select('kind,id,data,updated_at,deleted,synced_at')
        .order('synced_at', { ascending: true })
        .limit(limit)
      if (cursor) query = query.gt('synced_at', cursor)
      const { data, error } = await query
      if (error) throw error
      return (data ?? []) as RemoteRecord[]
    },
  }
}
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run src/sync`
Expected: PASS (6 testes).

- [ ] **Step 6: Commit**

```bash
git add app/package.json app/package-lock.json app/src/sync
git commit -m "feat(sync): sincronização last-write-wins com cursor por synced_at"
```

---

### Task 9: Edge function de pesquisa de mercado (Deno)

**Files:**
- Create: `cloud/supabase/functions/_shared/market/types.ts`, `stats.ts`, `mercadolivre.ts`, `shopee.ts`, `cloud/supabase/functions/market-search/index.ts`
- Test: `cloud/supabase/functions/_shared/market/stats_test.ts`, `mercadolivre_test.ts`, `shopee_test.ts`

**Interfaces:**
- Produces (HTTP): `POST /functions/v1/market-search` com corpo `{ "keywords": string }`, que retorna `{ "sources": MarketSourceResult[] }` com a mesma forma de `MarketSourceResult` da Task 2.
- Produces (módulos): `summarize(prices: number[]): PriceSummary | null`, `getMlToken(fetchFn, clientId, clientSecret, now?)`, `resetMlTokenCache()`, `searchMercadoLivre(q, fetchFn, token)`, `mlSearchUrl(q)`, `searchShopee(q, fetchFn)`, `shopeeSearchUrl(q)`

- [ ] **Step 1: Instalar Deno (se não houver)**

Run: `winget install DenoLand.Deno` e depois `deno --version`
Expected: `deno 2.x`.

- [ ] **Step 2: Escrever os testes de estatística**

`cloud/supabase/functions/_shared/market/stats_test.ts`:
```ts
import { assertEquals } from 'jsr:@std/assert@1'
import { summarize } from './stats.ts'

Deno.test('remove outlier pelo IQR', () => {
  assertEquals(summarize([1000, 2000, 3000, 4000, 100000]), { minCents: 1000, medianCents: 2500, maxCents: 4000, count: 4 })
})
Deno.test('um preço só', () => {
  assertEquals(summarize([500]), { minCents: 500, medianCents: 500, maxCents: 500, count: 1 })
})
Deno.test('vazio ou inválido', () => {
  assertEquals(summarize([]), null)
  assertEquals(summarize([0, -1]), null)
})
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `deno test cloud/supabase/functions/_shared`
Expected: FAIL (módulo `./stats.ts` não encontrado).

- [ ] **Step 4: Implementar tipos e estatística**

`cloud/supabase/functions/_shared/market/types.ts`:
```ts
// Manter igual a app/src/domain/types.ts (Listing, PriceSummary, MarketSourceResult).
export interface Listing {
  title: string
  priceCents: number
  url: string
  image?: string
}

export interface PriceSummary {
  minCents: number
  medianCents: number
  maxCents: number
  count: number
}

export type MarketSource = 'mercadolivre' | 'shopee'

export interface MarketSourceResult {
  source: MarketSource
  status: 'ok' | 'blocked' | 'error' | 'empty'
  summary: PriceSummary | null
  listings: Listing[]
  fallbackUrl: string
  message?: string
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>
```

`cloud/supabase/functions/_shared/market/stats.ts`:
```ts
import type { PriceSummary } from './types.ts'

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

export function summarize(prices: number[]): PriceSummary | null {
  const sorted = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b)
  if (!sorted.length) return null
  let kept = sorted
  if (sorted.length >= 4) {
    const q1 = quantile(sorted, 0.25)
    const q3 = quantile(sorted, 0.75)
    const iqr = q3 - q1
    kept = sorted.filter((p) => p >= q1 - 1.5 * iqr && p <= q3 + 1.5 * iqr)
  }
  return { minCents: kept[0], medianCents: Math.round(quantile(kept, 0.5)), maxCents: kept[kept.length - 1], count: kept.length }
}
```

- [ ] **Step 5: Escrever os testes do Mercado Livre e da Shopee**

`cloud/supabase/functions/_shared/market/mercadolivre_test.ts`:
```ts
import { assertEquals } from 'jsr:@std/assert@1'
import { getMlToken, mlSearchUrl, resetMlTokenCache, searchMercadoLivre } from './mercadolivre.ts'
import type { FetchFn } from './types.ts'

const reply = (body: unknown, status = 200): FetchFn => () => Promise.resolve(new Response(JSON.stringify(body), { status }))

Deno.test('resultado ok vira resumo + anúncios', async () => {
  const r = await searchMercadoLivre('suporte headset', reply({
    results: [
      { title: 'Suporte A', price: 39.9, permalink: 'https://ml/a', thumbnail: 'https://img/a' },
      { title: 'Suporte B', price: 59.9, permalink: 'https://ml/b' },
    ],
  }), 'tok')
  assertEquals(r.status, 'ok')
  assertEquals(r.summary, { minCents: 3990, medianCents: 4990, maxCents: 5990, count: 2 })
  assertEquals(r.listings[0], { title: 'Suporte A', priceCents: 3990, url: 'https://ml/a', image: 'https://img/a' })
  assertEquals(r.fallbackUrl, 'https://lista.mercadolivre.com.br/suporte-headset')
})

Deno.test('403 vira bloqueado', async () => {
  assertEquals((await searchMercadoLivre('x', reply({}, 403), 'tok')).status, 'blocked')
})

Deno.test('sem resultados vira vazio', async () => {
  assertEquals((await searchMercadoLivre('x', reply({ results: [] }), 'tok')).status, 'empty')
})

Deno.test('falha de rede vira erro', async () => {
  const r = await searchMercadoLivre('x', () => Promise.reject(new Error('offline')), 'tok')
  assertEquals(r.status, 'error')
})

Deno.test('token é reutilizado enquanto válido', async () => {
  resetMlTokenCache()
  let calls = 0
  const f: FetchFn = () => {
    calls++
    return Promise.resolve(new Response(JSON.stringify({ access_token: 'abc', expires_in: 21600 })))
  }
  assertEquals(await getMlToken(f, 'id', 'secret', 0), 'abc')
  assertEquals(await getMlToken(f, 'id', 'secret', 1000), 'abc')
  assertEquals(calls, 1)
})

Deno.test('mlSearchUrl', () => assertEquals(mlSearchUrl(' vaso  geométrico '), 'https://lista.mercadolivre.com.br/vaso-geom%C3%A9trico'))
```

`cloud/supabase/functions/_shared/market/shopee_test.ts`:
```ts
import { assertEquals } from 'jsr:@std/assert@1'
import { searchShopee, shopeeSearchUrl } from './shopee.ts'
import type { FetchFn } from './types.ts'

const reply = (body: unknown, status = 200): FetchFn => () => Promise.resolve(new Response(JSON.stringify(body), { status }))

Deno.test('itens ok', async () => {
  const r = await searchShopee('vaso', reply({
    items: [
      { item_basic: { name: 'Vaso 1', price: 2990000, itemid: 11, shopid: 22, image: 'abc' } },
      { item_basic: { name: 'Vaso 2', price: 4990000, itemid: 12, shopid: 22 } },
    ],
  }))
  assertEquals(r.status, 'ok')
  assertEquals(r.listings[0], { title: 'Vaso 1', priceCents: 2990, url: 'https://shopee.com.br/product/22/11', image: 'https://down-br.img.susercontent.com/file/abc' })
  assertEquals(r.summary?.count, 2)
})

Deno.test('resposta de bloqueio da Shopee', async () => {
  const r = await searchShopee('vaso', reply({ error: 90309999 }))
  assertEquals(r.status, 'blocked')
  assertEquals(r.fallbackUrl, shopeeSearchUrl('vaso'))
})

Deno.test('HTTP 403 também é bloqueio', async () => {
  assertEquals((await searchShopee('vaso', reply({}, 403))).status, 'blocked')
})

Deno.test('shopeeSearchUrl', () => assertEquals(shopeeSearchUrl('vaso 3d'), 'https://shopee.com.br/search?keyword=vaso%203d'))
```

- [ ] **Step 6: Rodar e ver falhar**

Run: `deno test cloud/supabase/functions/_shared`
Expected: FAIL (módulos `./mercadolivre.ts` e `./shopee.ts` não encontrados).

- [ ] **Step 7: Implementar Mercado Livre e Shopee**

`cloud/supabase/functions/_shared/market/mercadolivre.ts`:
```ts
import { summarize } from './stats.ts'
import type { FetchFn, MarketSourceResult } from './types.ts'

let cached: { token: string; expiresAt: number } | null = null

export function resetMlTokenCache() {
  cached = null
}

export async function getMlToken(fetchFn: FetchFn, clientId: string, clientSecret: string, now = Date.now()): Promise<string> {
  if (cached && cached.expiresAt > now) return cached.token
  const res = await fetchFn('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
  })
  if (!res.ok) throw new Error(`ml-token-${res.status}`)
  const json = (await res.json()) as { access_token: string; expires_in: number }
  cached = { token: json.access_token, expiresAt: now + (json.expires_in - 60) * 1000 }
  return json.access_token
}

export function mlSearchUrl(q: string): string {
  return `https://lista.mercadolivre.com.br/${encodeURIComponent(q.trim().replace(/\s+/g, '-'))}`
}

export async function searchMercadoLivre(q: string, fetchFn: FetchFn, token: string): Promise<MarketSourceResult> {
  const base = { source: 'mercadolivre' as const, fallbackUrl: mlSearchUrl(q) }
  try {
    const res = await fetchFn(`https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(q)}&limit=50`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    })
    if (res.status === 401 || res.status === 403) return { ...base, status: 'blocked', summary: null, listings: [], message: `HTTP ${res.status}` }
    if (!res.ok) return { ...base, status: 'error', summary: null, listings: [], message: `HTTP ${res.status}` }
    const json = (await res.json()) as { results?: { title: string; price: number; permalink: string; thumbnail?: string }[] }
    const listings = (json.results ?? [])
      .filter((r) => typeof r.price === 'number')
      .map((r) => ({ title: r.title, priceCents: Math.round(r.price * 100), url: r.permalink, ...(r.thumbnail ? { image: r.thumbnail } : {}) }))
    if (!listings.length) return { ...base, status: 'empty', summary: null, listings: [] }
    return { ...base, status: 'ok', summary: summarize(listings.map((l) => l.priceCents)), listings: listings.slice(0, 20) }
  } catch (e) {
    return { ...base, status: 'error', summary: null, listings: [], message: String(e) }
  }
}
```

`cloud/supabase/functions/_shared/market/shopee.ts`:
```ts
import { summarize } from './stats.ts'
import type { FetchFn, MarketSourceResult } from './types.ts'

export function shopeeSearchUrl(q: string): string {
  return `https://shopee.com.br/search?keyword=${encodeURIComponent(q.trim())}`
}

interface ShopeeItem {
  item_basic?: { name: string; price: number; itemid: number; shopid: number; image?: string }
}

// Melhor esforço: a Shopee costuma bloquear chamadas automatizadas. Bloqueio nunca é erro fatal.
export async function searchShopee(q: string, fetchFn: FetchFn): Promise<MarketSourceResult> {
  const base = { source: 'shopee' as const, fallbackUrl: shopeeSearchUrl(q) }
  try {
    const url = `https://shopee.com.br/api/v4/search/search_items?by=relevancy&keyword=${encodeURIComponent(q)}&limit=30&newest=0&order=desc&page_type=search&scenario=PAGE_GLOBAL_SEARCH&version=2`
    const res = await fetchFn(url, {
      headers: {
        accept: 'application/json',
        'x-api-source': 'pc',
        referer: shopeeSearchUrl(q),
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      },
    })
    if (!res.ok) return { ...base, status: 'blocked', summary: null, listings: [], message: `HTTP ${res.status}` }
    const json = (await res.json()) as { items?: ShopeeItem[] | null }
    if (!Array.isArray(json.items)) return { ...base, status: 'blocked', summary: null, listings: [] }
    const listings = json.items
      .map((i) => i.item_basic)
      .filter((b): b is NonNullable<ShopeeItem['item_basic']> => !!b && typeof b.price === 'number')
      .map((b) => ({
        title: b.name,
        priceCents: Math.round(b.price / 1000),
        url: `https://shopee.com.br/product/${b.shopid}/${b.itemid}`,
        ...(b.image ? { image: `https://down-br.img.susercontent.com/file/${b.image}` } : {}),
      }))
    if (!listings.length) return { ...base, status: 'empty', summary: null, listings: [] }
    return { ...base, status: 'ok', summary: summarize(listings.map((l) => l.priceCents)), listings: listings.slice(0, 20) }
  } catch (e) {
    return { ...base, status: 'error', summary: null, listings: [], message: String(e) }
  }
}
```

- [ ] **Step 8: Rodar e ver passar**

Run: `deno test cloud/supabase/functions/_shared`
Expected: PASS (todos).

- [ ] **Step 9: Escrever a função HTTP**

`cloud/supabase/functions/market-search/index.ts`:
```ts
import { getMlToken, mlSearchUrl, searchMercadoLivre } from '../_shared/market/mercadolivre.ts'
import { searchShopee } from '../_shared/market/shopee.ts'
import type { MarketSourceResult } from '../_shared/market/types.ts'

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const body = (await req.json().catch(() => ({}))) as { keywords?: unknown }
  const q = String(body.keywords ?? '').trim().slice(0, 120)
  if (!q) return json({ error: 'keywords-required' }, 400)

  const ml = (async (): Promise<MarketSourceResult> => {
    try {
      const token = await getMlToken(fetch, Deno.env.get('ML_CLIENT_ID') ?? '', Deno.env.get('ML_CLIENT_SECRET') ?? '')
      return await searchMercadoLivre(q, fetch, token)
    } catch (e) {
      return { source: 'mercadolivre', status: 'error', summary: null, listings: [], fallbackUrl: mlSearchUrl(q), message: String(e) }
    }
  })()

  const sources = await Promise.all([ml, searchShopee(q, fetch)])
  return json({ sources })
})
```

- [ ] **Step 10: Verificar tipos**

Run: `deno check cloud/supabase/functions/market-search/index.ts`
Expected: sem erros.

- [ ] **Step 11: Publicar** *(precisa do Pedro: app do Mercado Livre criado, seção 3 de `docs/setup.md`)*

Run (em `cloud/`): `npx supabase secrets set ML_CLIENT_ID=... ML_CLIENT_SECRET=...` e `npx supabase functions deploy market-search`
Expected: "Deployed Function market-search".

- [ ] **Step 12: Commit**

```bash
git add cloud/supabase/functions
git commit -m "feat(cloud): função market-search (Mercado Livre + Shopee)"
```

---

### Task 10: Cliente de mercado no app

**Files:**
- Create: `app/src/market/marketClient.ts`
- Test: `app/src/market/marketClient.test.ts`

**Interfaces:**
- Consumes: `MarketSourceResult`, `MarketSearch` (Task 2), `newId`, `nowIso` (Task 2)
- Produces:
  - `class OfflineError extends Error`
  - `type InvokeFn = (name: string, options: { body: unknown }) => Promise<{ data: unknown; error: unknown }>`
  - `searchMarket(keywords: string, invoke: InvokeFn, online: boolean): Promise<MarketSourceResult[]>`
  - `type MarketPosition = 'below' | 'within' | 'above'`, `positionVsMarket(priceCents: number, medianCents: number, tolerancePct?: number): MarketPosition`
  - `referenceMedian(results: MarketSourceResult[]): number | null`
  - `newMarketSearch(keywords: string, results: MarketSourceResult[], quoteId: string | null): MarketSearch`

- [ ] **Step 1: Escrever os testes**

`app/src/market/marketClient.test.ts`:
```ts
import { describe, expect, test, vi } from 'vitest'
import type { MarketSourceResult } from '../domain/types'
import { OfflineError, newMarketSearch, positionVsMarket, referenceMedian, searchMarket } from './marketClient'

const ml: MarketSourceResult = { source: 'mercadolivre', status: 'ok', summary: { minCents: 3000, medianCents: 5000, maxCents: 8000, count: 10 }, listings: [], fallbackUrl: 'https://ml' }
const shopee: MarketSourceResult = { source: 'shopee', status: 'ok', summary: { minCents: 2000, medianCents: 4000, maxCents: 6000, count: 8 }, listings: [], fallbackUrl: 'https://sh' }
const blocked: MarketSourceResult = { ...shopee, status: 'blocked', summary: null }

describe('searchMarket', () => {
  test('chama a função com as palavras-chave', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: { sources: [ml] }, error: null })
    expect(await searchMarket('vaso', invoke, true)).toEqual([ml])
    expect(invoke).toHaveBeenCalledWith('market-search', { body: { keywords: 'vaso' } })
  })
  test('offline lança OfflineError sem chamar a rede', async () => {
    const invoke = vi.fn()
    await expect(searchMarket('vaso', invoke, false)).rejects.toBeInstanceOf(OfflineError)
    expect(invoke).not.toHaveBeenCalled()
  })
  test('erro da função é propagado', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: new Error('boom') })
    await expect(searchMarket('vaso', invoke, true)).rejects.toThrow('boom')
  })
})

test('positionVsMarket com tolerância de 10%', () => {
  expect(positionVsMarket(4400, 5000)).toBe('below')
  expect(positionVsMarket(5400, 5000)).toBe('within')
  expect(positionVsMarket(5600, 5000)).toBe('above')
})

test('referenceMedian prefere o Mercado Livre e cai para a Shopee', () => {
  expect(referenceMedian([shopee, ml])).toBe(5000)
  expect(referenceMedian([shopee])).toBe(4000)
  expect(referenceMedian([blocked])).toBeNull()
})

test('newMarketSearch', () => {
  const s = newMarketSearch('vaso', [ml], 'q1')
  expect(s).toMatchObject({ keywords: 'vaso', quoteId: 'q1', results: [ml], deleted: false })
  expect(s.id).toBeTruthy()
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/market`
Expected: FAIL (`Failed to resolve import "./marketClient"`).

- [ ] **Step 3: Implementar**

`app/src/market/marketClient.ts`:
```ts
import { newId, nowIso } from '../domain/ids'
import type { MarketSearch, MarketSourceResult } from '../domain/types'

export class OfflineError extends Error {
  constructor() {
    super('offline')
  }
}

export type InvokeFn = (name: string, options: { body: unknown }) => Promise<{ data: unknown; error: unknown }>

export async function searchMarket(keywords: string, invoke: InvokeFn, online: boolean): Promise<MarketSourceResult[]> {
  if (!online) throw new OfflineError()
  const { data, error } = await invoke('market-search', { body: { keywords } })
  if (error) throw error instanceof Error ? error : new Error(String(error))
  return (data as { sources: MarketSourceResult[] }).sources
}

export type MarketPosition = 'below' | 'within' | 'above'

export function positionVsMarket(priceCents: number, medianCents: number, tolerancePct = 10): MarketPosition {
  const diffPct = ((priceCents - medianCents) / medianCents) * 100
  if (diffPct < -tolerancePct) return 'below'
  if (diffPct > tolerancePct) return 'above'
  return 'within'
}

export function referenceMedian(results: MarketSourceResult[]): number | null {
  const ml = results.find((r) => r.source === 'mercadolivre' && r.summary)
  const any = ml ?? results.find((r) => r.summary)
  return any?.summary?.medianCents ?? null
}

export function newMarketSearch(keywords: string, results: MarketSourceResult[], quoteId: string | null): MarketSearch {
  const now = nowIso()
  return { id: newId(), quoteId, keywords, results, createdAt: now, updatedAt: now, deleted: false }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run src/market`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/market
git commit -m "feat(market): cliente da pesquisa de mercado"
```

---

### Task 11: Compartilhamento (WhatsApp, PDF, upload, abrir links)

**Files:**
- Create: `app/src/share/whatsapp.ts`, `app/src/share/pdf.ts`, `app/src/share/upload.ts`, `app/src/platform/openExternal.ts`
- Test: `app/src/share/whatsapp.test.ts`, `app/src/share/pdf.test.ts`, `app/src/share/upload.test.ts`, `app/src/platform/openExternal.test.ts`

**Interfaces:**
- Consumes: `formatBRL` (Task 2)
- Produces:
  - `interface ShareInfo { headerName: string; customer: string; description: string; quantity: number; finalPriceCents: number; validityDays: number; pdfUrl: string | null }`
  - `buildWhatsAppText(info: ShareInfo): string`, `whatsappUrl(text: string): string`
  - `type PdfData = Omit<ShareInfo, 'pdfUrl'> & { headerContact: string; createdAt: string }`, `generateQuotePdf(d: PdfData): Blob`
  - `uploadQuotePdf(client: SupabaseClient, userId: string, token: string, pdf: Blob): Promise<string>`
  - `openExternal(url: string): Promise<void>`

- [ ] **Step 1: Instalar dependências**

Run: `npm i jspdf @tauri-apps/plugin-opener @capacitor/core @capacitor/app-launcher`

- [ ] **Step 2: Escrever os testes**

`app/src/share/whatsapp.test.ts`:
```ts
import { expect, test } from 'vitest'
import { buildWhatsAppText, whatsappUrl } from './whatsapp'

const info = { headerName: 'PrintHub 3D', customer: 'Ana', description: 'Vaso geométrico', quantity: 2, finalPriceCents: 8990, validityDays: 7, pdfUrl: null }

test('texto sem link', () => {
  expect(buildWhatsAppText(info).replace(/ /g, ' ')).toBe(
    ['Olá, Ana!', 'Segue o orçamento de PrintHub 3D:', '', '• Vaso geométrico', '• Quantidade: 2', '• Valor total: R$ 89,90', '• Validade: 7 dias'].join('\n'),
  )
})

test('texto com link do PDF e cliente vazio', () => {
  const text = buildWhatsAppText({ ...info, customer: '', description: '', pdfUrl: 'https://x/q.pdf' })
  expect(text.startsWith('Olá!')).toBe(true)
  expect(text).toContain('• Peça impressa em 3D')
  expect(text.endsWith('Orçamento completo: https://x/q.pdf')).toBe(true)
})

test('whatsappUrl codifica o texto', () => {
  expect(whatsappUrl('a b\nc')).toBe('https://wa.me/?text=a%20b%0Ac')
})
```

`app/src/share/pdf.test.ts`:
```ts
import { expect, test } from 'vitest'
import { generateQuotePdf } from './pdf'

test('gera um PDF', () => {
  const blob = generateQuotePdf({
    headerName: 'PrintHub 3D', headerContact: '(11) 99999-0000', customer: 'Ana', description: 'Vaso',
    quantity: 1, finalPriceCents: 4990, validityDays: 7, createdAt: '2026-10-13T12:00:00.000Z',
  })
  expect(blob.type).toBe('application/pdf')
  expect(blob.size).toBeGreaterThan(500)
})
```

`app/src/share/upload.test.ts`:
```ts
import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, test, vi } from 'vitest'
import { uploadQuotePdf } from './upload'

test('envia para <uid>/<token>.pdf e retorna a URL pública', async () => {
  const upload = vi.fn().mockResolvedValue({ error: null })
  const getPublicUrl = vi.fn().mockReturnValue({ data: { publicUrl: 'https://cdn/u1/t1.pdf' } })
  const client = { storage: { from: vi.fn().mockReturnValue({ upload, getPublicUrl }) } } as unknown as SupabaseClient
  const blob = new Blob(['%PDF'], { type: 'application/pdf' })
  expect(await uploadQuotePdf(client, 'u1', 't1', blob)).toBe('https://cdn/u1/t1.pdf')
  expect(client.storage.from).toHaveBeenCalledWith('quote-pdfs')
  expect(upload).toHaveBeenCalledWith('u1/t1.pdf', blob, { contentType: 'application/pdf', upsert: true })
})

test('erro no upload é propagado', async () => {
  const upload = vi.fn().mockResolvedValue({ error: new Error('negado') })
  const client = { storage: { from: () => ({ upload, getPublicUrl: vi.fn() }) } } as unknown as SupabaseClient
  await expect(uploadQuotePdf(client, 'u1', 't1', new Blob())).rejects.toThrow('negado')
})
```

`app/src/platform/openExternal.test.ts`:
```ts
import { expect, test, vi } from 'vitest'
import { openExternal } from './openExternal'

test('no navegador usa window.open', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  await openExternal('https://wa.me/?text=oi')
  expect(open).toHaveBeenCalledWith('https://wa.me/?text=oi', '_blank')
})
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run src/share src/platform`
Expected: FAIL (módulos não encontrados).

- [ ] **Step 4: Implementar**

`app/src/share/whatsapp.ts`:
```ts
import { formatBRL } from '../domain/money'

export interface ShareInfo {
  headerName: string
  customer: string
  description: string
  quantity: number
  finalPriceCents: number
  validityDays: number
  pdfUrl: string | null
}

export function buildWhatsAppText(i: ShareInfo): string {
  const lines = [
    i.customer ? `Olá, ${i.customer}!` : 'Olá!',
    `Segue o orçamento de ${i.headerName}:`,
    '',
    `• ${i.description || 'Peça impressa em 3D'}`,
    `• Quantidade: ${i.quantity}`,
    `• Valor total: ${formatBRL(i.finalPriceCents)}`,
    `• Validade: ${i.validityDays} dias`,
  ]
  if (i.pdfUrl) lines.push('', `Orçamento completo: ${i.pdfUrl}`)
  return lines.join('\n')
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`
}
```

`app/src/share/pdf.ts`:
```ts
import { jsPDF } from 'jspdf'
import { formatBRL } from '../domain/money'
import type { ShareInfo } from './whatsapp'

export type PdfData = Omit<ShareInfo, 'pdfUrl'> & { headerContact: string; createdAt: string }

export function generateQuotePdf(d: PdfData): Blob {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  doc.setFontSize(18)
  doc.text(d.headerName, 20, 20)
  doc.setFontSize(10)
  if (d.headerContact) doc.text(d.headerContact, 20, 27)
  doc.setFontSize(14)
  doc.text('Orçamento', 20, 42)
  doc.setFontSize(11)

  const rows: [string, string][] = [
    ['Cliente', d.customer || '—'],
    ['Descrição', d.description || 'Peça impressa em 3D'],
    ['Quantidade', String(d.quantity)],
    ['Data', new Date(d.createdAt).toLocaleDateString('pt-BR')],
    ['Validade', `${d.validityDays} dias`],
  ]
  let y = 52
  for (const [label, value] of rows) {
    doc.text(`${label}:`, 20, y)
    const wrapped = doc.splitTextToSize(value, 120) as string[]
    doc.text(wrapped, 60, y)
    y += 7 * Math.max(1, wrapped.length)
  }

  doc.setFontSize(16)
  doc.text(`Total: ${formatBRL(d.finalPriceCents).replace(/ /g, ' ')}`, 20, y + 6)
  return doc.output('blob')
}
```

`app/src/share/upload.ts`:
```ts
import type { SupabaseClient } from '@supabase/supabase-js'

export async function uploadQuotePdf(client: SupabaseClient, userId: string, token: string, pdf: Blob): Promise<string> {
  const path = `${userId}/${token}.pdf`
  const bucket = client.storage.from('quote-pdfs')
  const { error } = await bucket.upload(path, pdf, { contentType: 'application/pdf', upsert: true })
  if (error) throw error
  return bucket.getPublicUrl(path).data.publicUrl
}
```

`app/src/platform/openExternal.ts`:
```ts
import { Capacitor } from '@capacitor/core'

export async function openExternal(url: string): Promise<void> {
  if ('__TAURI_INTERNALS__' in window) {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
    return
  }
  if (Capacitor.isNativePlatform()) {
    const { AppLauncher } = await import('@capacitor/app-launcher')
    await AppLauncher.openUrl({ url })
    return
  }
  window.open(url, '_blank')
}
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run src/share src/platform`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add app/package.json app/package-lock.json app/src/share app/src/platform
git commit -m "feat(share): texto de WhatsApp, PDF do orçamento, upload e abertura de links"
```

---

### Task 12: Casca do app (login, navegação, sincronização, campos)

**Files:**
- Create: `app/src/cloud/supabase.ts`, `app/src/app/useOnline.ts`, `app/src/app/session.ts`, `app/src/app/useSession.ts`, `app/src/app/SyncProvider.tsx`, `app/src/app/AppShell.tsx`, `app/src/app/LoginScreen.tsx`, `app/src/ui/fields.tsx`
- Create (stubs, substituídos nas Tasks 13–15): `app/src/quote/QuickQuoteScreen.tsx`, `app/src/quotes/QuotesScreen.tsx`, `app/src/filaments/FilamentsScreen.tsx`, `app/src/settings/SettingsScreen.tsx`
- Modify: `app/src/App.tsx`, `app/src/App.test.tsx`
- Test: `app/src/app/AppShell.test.tsx`, `app/src/app/LoginScreen.test.tsx`, `app/src/app/useOnline.test.tsx`

**Interfaces:**
- Consumes: `db`, `ensureSeeds` (Task 6), `syncOnce`, `createSupabaseRemote`, `RemoteStore` (Task 8)
- Produces:
  - `supabase: SupabaseClient`
  - `useOnline(): boolean`
  - `SessionContext`, `useUserId(): string`, `useSession(client): Session | null | undefined`
  - `SyncProvider({ remote, intervalMs?, children })`, `useSync(): { status: SyncStatus; requestSync: () => Promise<void> }`, `SYNC_LABELS`
  - `AppShell({ syncLabel? })`, `LoginScreen({ signIn })`
  - `fields.tsx`: `inputCls`, `buttonCls`, `secondaryButtonCls`, `Field`, `TextInput`, `NumberInput`, `MoneyInput`
  - Rotas: `/` e `/orcamento/:id` → `QuickQuoteScreen`, `/orcamentos` → `QuotesScreen`, `/filamentos` → `FilamentsScreen`, `/config` → `SettingsScreen({ onLogout })`

- [ ] **Step 1: Instalar o roteador**

Run: `npm i react-router-dom`

- [ ] **Step 2: Escrever os testes**

`app/src/app/AppShell.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test } from 'vitest'
import { AppShell } from './AppShell'

test('mostra a navegação principal e o status de sync', () => {
  render(<MemoryRouter><AppShell syncLabel="Sincronizado" /></MemoryRouter>)
  const nav = screen.getByRole('navigation', { name: 'Principal' })
  for (const name of ['Orçamento', 'Orçamentos', 'Filamentos', 'Config']) {
    expect(nav).toContainElement(screen.getByRole('link', { name }))
  }
  expect(screen.getByText('Sincronizado')).toBeInTheDocument()
})
```

`app/src/app/LoginScreen.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { LoginScreen } from './LoginScreen'

test('envia e-mail e senha', async () => {
  const signIn = vi.fn().mockResolvedValue(undefined)
  render(<LoginScreen signIn={signIn} />)
  await userEvent.type(screen.getByLabelText('E-mail'), 'pedro@exemplo.com')
  await userEvent.type(screen.getByLabelText('Senha'), 'segredo')
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  expect(signIn).toHaveBeenCalledWith('pedro@exemplo.com', 'segredo')
})

test('mostra erro quando o login falha', async () => {
  render(<LoginScreen signIn={vi.fn().mockRejectedValue(new Error('x'))} />)
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos')
})
```

`app/src/app/useOnline.test.tsx`:
```tsx
import { act, renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useOnline } from './useOnline'

test('acompanha eventos online/offline', () => {
  const { result } = renderHook(() => useOnline())
  act(() => { window.dispatchEvent(new Event('offline')) })
  expect(result.current).toBe(false)
  act(() => { window.dispatchEvent(new Event('online')) })
  expect(result.current).toBe(true)
})
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx vitest run src/app`
Expected: FAIL (módulos não encontrados).

- [ ] **Step 4: Implementar cliente, hooks e campos**

`app/src/cloud/supabase.ts`:
```ts
import { createClient } from '@supabase/supabase-js'

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL ?? 'http://localhost:54321',
  import.meta.env.VITE_SUPABASE_ANON_KEY ?? 'anon-key-ausente',
)
```

`app/src/app/useOnline.ts`:
```ts
import { useEffect, useState } from 'react'

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}
```

`app/src/app/session.ts`:
```ts
import type { Session } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'

export const SessionContext = createContext<Session | null>(null)

export function useUserId(): string {
  const session = useContext(SessionContext)
  if (!session) throw new Error('Sem sessão ativa')
  return session.user.id
}
```

`app/src/app/useSession.ts`:
```ts
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'

export function useSession(client: SupabaseClient): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    void client.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = client.auth.onAuthStateChange((_event, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [client])
  return session
}
```

`app/src/app/SyncProvider.tsx`:
```tsx
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { db } from '../db/db'
import { syncOnce } from '../sync/syncEngine'
import type { RemoteStore } from '../sync/types'
import { useOnline } from './useOnline'

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline'

export const SYNC_LABELS: Record<SyncStatus, string> = {
  idle: 'Sincronizado',
  syncing: 'Sincronizando…',
  error: 'Erro ao sincronizar',
  offline: 'Offline',
}

const SyncContext = createContext<{ status: SyncStatus; requestSync: () => Promise<void> }>({
  status: 'idle',
  requestSync: async () => {},
})

export function SyncProvider({ remote, intervalMs = 60_000, children }: { remote: RemoteStore; intervalMs?: number; children: ReactNode }) {
  const online = useOnline()
  const [status, setStatus] = useState<SyncStatus>('idle')
  const running = useRef(false)

  const requestSync = useCallback(async () => {
    if (!navigator.onLine) {
      setStatus('offline')
      return
    }
    if (running.current) return
    running.current = true
    setStatus('syncing')
    try {
      await syncOnce(db, remote)
      setStatus('idle')
    } catch {
      setStatus('error')
    } finally {
      running.current = false
    }
  }, [remote])

  useEffect(() => {
    if (online) void requestSync()
    else setStatus('offline')
  }, [online, requestSync])

  useEffect(() => {
    const timer = setInterval(() => void requestSync(), intervalMs)
    return () => clearInterval(timer)
  }, [requestSync, intervalMs])

  return <SyncContext.Provider value={{ status, requestSync }}>{children}</SyncContext.Provider>
}

export const useSync = () => useContext(SyncContext)
```

`app/src/ui/fields.tsx`:
```tsx
import { useEffect, useState, type ReactNode } from 'react'
import { parseBRL } from '../domain/money'

export const inputCls =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base dark:border-zinc-700 dark:bg-zinc-900'
export const buttonCls = 'rounded-lg bg-orange-600 px-4 py-2 font-medium text-white disabled:opacity-40'
export const secondaryButtonCls = 'rounded-lg border border-zinc-300 px-4 py-2 disabled:opacity-40 dark:border-zinc-700'

export function Field({ label, highlight, children }: { label: string; highlight?: boolean; children: ReactNode }) {
  return (
    <label className={`block space-y-1 ${highlight ? 'rounded-lg p-1 ring-2 ring-amber-400' : ''}`}>
      <span className="text-sm text-zinc-500">{label}</span>
      {children}
    </label>
  )
}

export function TextInput(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; highlight?: boolean }) {
  return (
    <Field label={props.label} highlight={props.highlight}>
      <input className={inputCls} value={props.value} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
    </Field>
  )
}

const toNumber = (text: string) => Number(text.replace(',', '.'))

export function NumberInput(props: { label: string; value: number; onChange: (n: number) => void; highlight?: boolean }) {
  const [text, setText] = useState(String(props.value))
  useEffect(() => {
    // Só ressincroniza quando o valor externo muda de fato (não apaga "4," enquanto digita).
    setText((current) => (toNumber(current) === props.value ? current : String(props.value)))
  }, [props.value])
  return (
    <Field label={props.label} highlight={props.highlight}>
      <input
        className={inputCls}
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const n = toNumber(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(n)) props.onChange(n)
        }}
      />
    </Field>
  )
}

const centsToText = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

export function MoneyInput(props: { label: string; cents: number; onChange: (cents: number) => void }) {
  const [text, setText] = useState(centsToText(props.cents))
  useEffect(() => setText(centsToText(props.cents)), [props.cents])
  return (
    <Field label={props.label}>
      <input
        className={inputCls}
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const cents = parseBRL(text)
          if (cents !== null) props.onChange(cents)
          else setText(centsToText(props.cents))
        }}
      />
    </Field>
  )
}
```

- [ ] **Step 5: Implementar casca, login, stubs e rotas**

`app/src/app/AppShell.tsx`:
```tsx
import { NavLink, Outlet } from 'react-router-dom'

const LINKS = [
  { to: '/', label: 'Orçamento', end: true },
  { to: '/orcamentos', label: 'Orçamentos', end: false },
  { to: '/filamentos', label: 'Filamentos', end: false },
  { to: '/config', label: 'Config', end: false },
]

export function AppShell({ syncLabel }: { syncLabel?: string }) {
  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-900 md:flex dark:bg-zinc-950 dark:text-zinc-100">
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-10 flex border-t border-zinc-200 bg-white md:static md:w-52 md:flex-col md:border-t-0 md:border-r md:p-3 dark:border-zinc-800 dark:bg-zinc-900"
      >
        {LINKS.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) =>
              `flex-1 px-2 py-3 text-center text-sm md:flex-none md:rounded-lg md:text-left ${isActive ? 'font-semibold text-orange-600' : ''}`
            }
          >
            {l.label}
          </NavLink>
        ))}
        {syncLabel && <span className="hidden text-xs text-zinc-500 md:mt-auto md:block">{syncLabel}</span>}
      </nav>
      <main className="mx-auto w-full max-w-3xl p-4 pb-24 md:pb-4">
        <Outlet />
      </main>
    </div>
  )
}
```

`app/src/app/LoginScreen.tsx`:
```tsx
import { useState } from 'react'
import { Field, TextInput, buttonCls, inputCls } from '../ui/fields'

export function LoginScreen({ signIn }: { signIn: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <main className="mx-auto max-w-sm space-y-4 p-6">
      <h1 className="text-2xl font-bold">PrintHub</h1>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError(null)
          try {
            await signIn(email, password)
          } catch {
            setError('E-mail ou senha incorretos, ou sem internet.')
          } finally {
            setBusy(false)
          }
        }}
      >
        <TextInput label="E-mail" value={email} onChange={setEmail} />
        <Field label="Senha">
          <input type="password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button className={buttonCls} disabled={busy}>Entrar</button>
      </form>
    </main>
  )
}
```

Stubs (cada um será substituído na task indicada):

`app/src/quote/QuickQuoteScreen.tsx` (Task 14):
```tsx
export function QuickQuoteScreen() {
  return <h1 className="text-xl font-bold">Orçamento</h1>
}
```

`app/src/quotes/QuotesScreen.tsx` (Task 15):
```tsx
export function QuotesScreen() {
  return <h1 className="text-xl font-bold">Orçamentos</h1>
}
```

`app/src/filaments/FilamentsScreen.tsx` (Task 15):
```tsx
export function FilamentsScreen() {
  return <h1 className="text-xl font-bold">Filamentos</h1>
}
```

`app/src/settings/SettingsScreen.tsx` (Task 15):
```tsx
export function SettingsScreen(_props: { onLogout?: () => void }) {
  return <h1 className="text-xl font-bold">Configurações</h1>
}
```

`app/src/App.tsx`:
```tsx
import { useEffect } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './app/AppShell'
import { LoginScreen } from './app/LoginScreen'
import { SessionContext } from './app/session'
import { SYNC_LABELS, SyncProvider, useSync } from './app/SyncProvider'
import { useSession } from './app/useSession'
import { supabase } from './cloud/supabase'
import { db } from './db/db'
import { ensureSeeds } from './db/seeds'
import { FilamentsScreen } from './filaments/FilamentsScreen'
import { QuickQuoteScreen } from './quote/QuickQuoteScreen'
import { QuotesScreen } from './quotes/QuotesScreen'
import { SettingsScreen } from './settings/SettingsScreen'
import { createSupabaseRemote } from './sync/supabaseRemote'

const remote = createSupabaseRemote(supabase)

function ShellWithSync() {
  const { status } = useSync()
  return <AppShell syncLabel={SYNC_LABELS[status]} />
}

export default function App() {
  const session = useSession(supabase)
  useEffect(() => {
    void ensureSeeds(db)
  }, [])

  if (session === undefined) return <p className="p-6">Carregando…</p>
  if (!session) {
    return (
      <LoginScreen
        signIn={async (email, password) => {
          const { error } = await supabase.auth.signInWithPassword({ email, password })
          if (error) throw error
        }}
      />
    )
  }

  return (
    <SessionContext.Provider value={session}>
      <SyncProvider remote={remote}>
        <HashRouter>
          <Routes>
            <Route element={<ShellWithSync />}>
              <Route index element={<QuickQuoteScreen />} />
              <Route path="orcamento/:id" element={<QuickQuoteScreen />} />
              <Route path="orcamentos" element={<QuotesScreen />} />
              <Route path="filamentos" element={<FilamentsScreen />} />
              <Route path="config" element={<SettingsScreen onLogout={() => void supabase.auth.signOut()} />} />
            </Route>
          </Routes>
        </HashRouter>
      </SyncProvider>
    </SessionContext.Provider>
  )
}
```

`app/src/App.test.tsx` (substituir: sem sessão, mostra o login):
```tsx
import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

vi.mock('./cloud/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}))

test('sem sessão mostra a tela de login', async () => {
  const { default: App } = await import('./App')
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument()
})
```

- [ ] **Step 6: Rodar testes, lint e build**

Run: `npm test && npm run lint && npm run build`
Expected: todos PASS, lint ok, build ok.

- [ ] **Step 7: Verificação manual (com Supabase configurado)**

Run: `npm run dev`, abra http://localhost:5173 e entre com o usuário criado no Supabase.
Expected: a navegação aparece. No Supabase, **Table Editor → records** continua vazio (seeds não sobem). Edite algo em uma task futura e confirme que aparece lá.

- [ ] **Step 8: Commit**

```bash
git add app
git commit -m "feat(app): casca com login, navegação, sincronização e campos"
```

---

### Task 13: Editor do orçamento rápido

**Files:**
- Create: `app/src/quote/form.ts`, `app/src/quote/useQuoteContext.ts`, `app/src/quote/MaterialsEditor.tsx`, `app/src/quote/ResultPanel.tsx`, `app/src/quote/QuickQuoteEditor.tsx`
- Test: `app/src/quote/form.test.ts`, `app/src/quote/QuickQuoteEditor.test.tsx`

**Interfaces:**
- Consumes: `calculateQuote`, `CalcError`, `CalcInput`, `findWarnings`, `WARNING_LABELS` (Task 3); `parseSlicedFile`, `ParsedSlice`, `ParsedMaterial`, `PARSE_WARNING_LABELS` (Tasks 4–5); `parseHoursInput`, `formatHours` (Task 4); `repo`, `SETTINGS_ID` (Task 6); campos (Task 12)
- Produces:
  - `interface QuoteContext { printers: PrinterProfile[]; filaments: Filament[]; channels: SalesChannel[]; settings: CostSettings }`
  - `interface QuoteForm { id: string | null; customer: string; description: string; printerId: string; channelId: string; materials: QuoteMaterial[]; hoursText: string; laborHours: number; quantity: number; packagingCents: number; shippingCents: number; overrides: QuoteOverrides; finalPriceCents: number | null }`
  - `type MissingField = 'printerId' | 'hoursText' | 'materials'`
  - `emptyForm(ctx): QuoteForm`, `formFromQuote(q: Quote): QuoteForm`, `buildCalcInput(form, ctx): CalcInput | null`, `matchFilament(m: ParsedMaterial, filaments: Filament[]): Filament | undefined`, `applyParsedSlice(form, parsed, ctx): { form: QuoteForm; missing: MissingField[] }`, `filamentLabel(f: Filament): string`
  - `useQuoteContext(): QuoteContext | undefined`
  - `QuickQuoteEditor({ ctx, initial?, footer? })` com `footer?: (s: { form: QuoteForm; breakdown: CalcBreakdown | null; frozen: boolean }) => ReactNode`

- [ ] **Step 1: Escrever os testes da lógica do formulário**

`app/src/quote/form.test.ts`:
```ts
import { describe, expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Filament, Quote } from '../domain/types'
import { applyParsedSlice, buildCalcInput, emptyForm, formFromQuote, matchFilament, type QuoteContext } from './form'

const white: Filament = { ...SEED_FILAMENTS[0], id: 'white', colorName: 'Branco', colorHex: '#FFFFFF' }
const petgRed: Filament = { ...SEED_FILAMENTS[0], id: 'petg-red', type: 'PETG', colorName: 'Vermelho', colorHex: '#E01010', pricePaidCents: 15000 }
const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: [SEED_FILAMENTS[0], white, petgRed], settings: SEED_SETTINGS }

describe('emptyForm', () => {
  test('usa a primeira impressora, canal e filamento, e a embalagem padrão', () => {
    const f = emptyForm(ctx)
    expect(f.printerId).toBe(SEED_PRINTERS[0].id)
    expect(f.channelId).toBe(SEED_CHANNELS[0].id)
    expect(f.materials).toEqual([{ filamentId: SEED_FILAMENTS[0].id, grams: 0 }])
    expect(f.packagingCents).toBe(SEED_SETTINGS.packagingCents)
    expect(f.finalPriceCents).toBeNull()
  })
})

describe('buildCalcInput', () => {
  test('junta formulário, impressora, canal, preço/kg e overrides', () => {
    const form = { ...emptyForm(ctx), hoursText: '5h', materials: [{ filamentId: 'petg-red', grams: 100 }], overrides: { marginPct: 80 } }
    const input = buildCalcInput(form, ctx)!
    expect(input.printHours).toBe(5)
    expect(input.materials).toEqual([{ grams: 100, pricePerKgCents: 15000 }])
    expect(input.printer.powerW).toBe(SEED_PRINTERS[0].powerW)
    expect(input.marginPct).toBe(80)
    expect(input.failureRatePct).toBe(SEED_SETTINGS.failureRatePct)
  })
  test('sem impressora válida retorna null', () => {
    expect(buildCalcInput({ ...emptyForm(ctx), printerId: 'x' }, ctx)).toBeNull()
  })
})

describe('matchFilament', () => {
  test('mesmo tipo e cor mais próxima', () => {
    expect(matchFilament({ type: 'PLA', colorHex: '#F8F8F8' }, ctx.filaments)?.id).toBe('white')
    expect(matchFilament({ type: 'petg', colorHex: '#000000' }, ctx.filaments)?.id).toBe('petg-red')
  })
  test('tipo desconhecido cai para todos os filamentos', () => {
    expect(matchFilament({ type: 'ABS', colorHex: '#FFFFFF' }, ctx.filaments)?.id).toBe('white')
  })
})

describe('applyParsedSlice', () => {
  test('preenche tempo, materiais e impressora', () => {
    const r = applyParsedSlice(emptyForm(ctx), {
      hours: 4 + 20 / 60,
      materials: [{ grams: 12.3, type: 'PLA', colorHex: '#FFFFFF' }, { grams: 4.5, type: 'PETG', colorHex: '#FF0000' }],
      printerModel: 'Elegoo Neptune 4 Pro',
      warnings: [],
    }, ctx)
    expect(r.form.hoursText).toBe('4h20')
    expect(r.form.materials).toEqual([{ filamentId: 'white', grams: 12.3 }, { filamentId: 'petg-red', grams: 4.5 }])
    expect(r.form.printerId).toBe('seed-printer-n4pro')
    expect(r.missing).toEqual([])
  })
  test('marca o que faltou e mantém o que havia', () => {
    const start = { ...emptyForm(ctx), hoursText: '1h' }
    const r = applyParsedSlice(start, { materials: [], warnings: ['hours-not-found', 'grams-not-found'] }, ctx)
    expect(r.form.hoursText).toBe('1h')
    expect(r.missing).toEqual(['printerId', 'hoursText', 'materials'])
  })
})

test('formFromQuote volta ao formulário', () => {
  const q = {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 2, channelId: 'c', printerId: 'p', printHours: 1.5,
    laborHours: 0, packagingCents: 200, shippingCents: 0, materials: [{ filamentId: 'f', grams: 10 }], overrides: {},
    finalPriceCents: null, status: 'draft', publicToken: 't', pdfUrl: null, snapshot: null, createdAt: '', updatedAt: '', deleted: false,
  } satisfies Quote
  expect(formFromQuote(q)).toMatchObject({ id: 'q1', customer: 'Ana', hoursText: '1h30', quantity: 2 })
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/quote/form.test.ts`
Expected: FAIL (`Failed to resolve import "./form"`).

- [ ] **Step 3: Implementar a lógica do formulário**

`app/src/quote/form.ts`:
```ts
import type { CalcInput } from '../calc/calculateQuote'
import { formatHours, parseHoursInput } from '../domain/duration'
import { pricePerKgCents } from '../domain/money'
import type { CostSettings, Filament, PrinterProfile, Quote, QuoteMaterial, QuoteOverrides, SalesChannel } from '../domain/types'
import type { ParsedMaterial, ParsedSlice } from '../parser/types'

export interface QuoteContext {
  printers: PrinterProfile[]
  filaments: Filament[]
  channels: SalesChannel[]
  settings: CostSettings
}

export interface QuoteForm {
  id: string | null
  customer: string
  description: string
  printerId: string
  channelId: string
  materials: QuoteMaterial[]
  hoursText: string
  laborHours: number
  quantity: number
  packagingCents: number
  shippingCents: number
  overrides: QuoteOverrides
  finalPriceCents: number | null
}

export type MissingField = 'printerId' | 'hoursText' | 'materials'

export const filamentLabel = (f: Filament) => `${f.type} ${f.colorName} (${f.brand})`

const activeFilaments = (filaments: Filament[]) => filaments.filter((f) => !f.archived)

export function emptyForm(ctx: QuoteContext): QuoteForm {
  return {
    id: null,
    customer: '',
    description: '',
    printerId: ctx.printers[0]?.id ?? '',
    channelId: ctx.channels[0]?.id ?? '',
    materials: [{ filamentId: activeFilaments(ctx.filaments)[0]?.id ?? '', grams: 0 }],
    hoursText: '',
    laborHours: 0,
    quantity: 1,
    packagingCents: ctx.settings.packagingCents,
    shippingCents: 0,
    overrides: {},
    finalPriceCents: null,
  }
}

export function formFromQuote(q: Quote): QuoteForm {
  return {
    id: q.id,
    customer: q.customer,
    description: q.description,
    printerId: q.printerId,
    channelId: q.channelId,
    materials: q.materials,
    hoursText: q.printHours > 0 ? formatHours(q.printHours) : '',
    laborHours: q.laborHours,
    quantity: q.quantity,
    packagingCents: q.packagingCents,
    shippingCents: q.shippingCents,
    overrides: q.overrides,
    finalPriceCents: q.finalPriceCents,
  }
}

export function buildCalcInput(form: QuoteForm, ctx: QuoteContext): CalcInput | null {
  const printer = ctx.printers.find((p) => p.id === form.printerId)
  const channel = ctx.channels.find((c) => c.id === form.channelId)
  if (!printer || !channel) return null
  return {
    materials: form.materials.map((m) => {
      const f = ctx.filaments.find((x) => x.id === m.filamentId)
      return { grams: m.grams, pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0 }
    }),
    printHours: parseHoursInput(form.hoursText) ?? 0,
    laborHours: form.laborHours,
    quantity: form.quantity,
    packagingCents: form.packagingCents,
    shippingCents: form.shippingCents,
    printer,
    channel,
    energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    failureRatePct: form.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: form.overrides.marginPct ?? ctx.settings.marginPct,
    finalPriceCents: form.finalPriceCents,
  }
}

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function colorDistance(a: string, b: string): number {
  const ra = hexToRgb(a)
  const rb = hexToRgb(b)
  if (!ra || !rb) return Number.POSITIVE_INFINITY
  return Math.hypot(ra[0] - rb[0], ra[1] - rb[1], ra[2] - rb[2])
}

export function matchFilament(m: ParsedMaterial, filaments: Filament[]): Filament | undefined {
  const active = activeFilaments(filaments)
  const sameType = m.type ? active.filter((f) => f.type.toLowerCase() === m.type!.toLowerCase()) : []
  const pool = sameType.length ? sameType : active
  if (!m.colorHex) return pool[0]
  return [...pool].sort((a, b) => colorDistance(a.colorHex, m.colorHex!) - colorDistance(b.colorHex, m.colorHex!))[0]
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

export function applyParsedSlice(form: QuoteForm, parsed: ParsedSlice, ctx: QuoteContext): { form: QuoteForm; missing: MissingField[] } {
  const missing: MissingField[] = []
  const next = { ...form }

  const model = parsed.printerModel ? normalize(parsed.printerModel) : ''
  const printer = model ? ctx.printers.find((p) => model.includes(normalize(p.name)) || normalize(p.name).includes(model)) : undefined
  if (printer) next.printerId = printer.id
  else missing.push('printerId')

  if (parsed.hours !== undefined) next.hoursText = formatHours(parsed.hours)
  else missing.push('hoursText')

  const materials = parsed.materials
    .filter((m) => (m.grams ?? 0) > 0)
    .map((m) => ({ filamentId: matchFilament(m, ctx.filaments)?.id ?? '', grams: m.grams! }))
  if (materials.length) next.materials = materials
  else missing.push('materials')

  return { form: next, missing }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run src/quote/form.test.ts`
Expected: PASS.

- [ ] **Step 5: Escrever o teste do editor**

`app/src/quote/QuickQuoteEditor.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Quote } from '../domain/types'
import { calculateQuote } from '../calc/calculateQuote'
import type { QuoteContext } from './form'
import { QuickQuoteEditor } from './QuickQuoteEditor'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

test('preço é recalculado ao digitar', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.type(screen.getByLabelText('Gramas 1'), '100')
  await userEvent.type(screen.getByLabelText('Tempo de impressão'), '5h')
  // AD5X: 1000 + 54 + 550 = 1604 × 1,1 = 1764,4 + 200 = 1964,4 × 1,6 = 3143,04
  expect(norm(screen.getByTestId('stat-Preço sugerido').textContent)).toBe('R$ 31,43')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('arquivo fatiado preenche os campos', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const file = new File(['; total estimated time: 2h 0m 0s\n; filament used [g] = 50\n; printer_model = Elegoo Neptune 4 Pro\n'], 'peca.gcode')
  await userEvent.upload(screen.getByLabelText('Arquivo fatiado'), file)
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('50')
  expect(screen.getByLabelText('Impressora')).toHaveValue('seed-printer-n4pro')
})

test('orçamento enviado fica congelado', () => {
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
  expect(screen.getByRole('status')).toHaveTextContent('valores congelados')
  expect(screen.getByLabelText('Cliente')).toBeDisabled()
  expect(norm(screen.getByTestId('stat-Preço final').textContent)).toBe('R$ 99,00')
})
```

- [ ] **Step 6: Rodar e ver falhar**

Run: `npx vitest run src/quote/QuickQuoteEditor.test.tsx`
Expected: FAIL (`Failed to resolve import "./QuickQuoteEditor"`).

- [ ] **Step 7: Implementar componentes**

`app/src/quote/useQuoteContext.ts`:
```ts
import { useLiveQuery } from 'dexie-react-hooks'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import type { QuoteContext } from './form'

export function useQuoteContext(): QuoteContext | undefined {
  return useLiveQuery(async () => {
    const [printers, filaments, channels, settings] = await Promise.all([
      repo.printers.list(),
      repo.filaments.list(),
      repo.channels.list(),
      repo.settings.get(SETTINGS_ID),
    ])
    return settings ? { printers, filaments, channels, settings } : undefined
  })
}
```

`app/src/quote/MaterialsEditor.tsx`:
```tsx
import type { Filament, QuoteMaterial } from '../domain/types'
import { Field, NumberInput, inputCls, secondaryButtonCls } from '../ui/fields'
import { filamentLabel } from './form'

export function MaterialsEditor(props: {
  materials: QuoteMaterial[]
  filaments: Filament[]
  highlight?: boolean
  onChange: (materials: QuoteMaterial[]) => void
}) {
  const active = props.filaments.filter((f) => !f.archived)
  const set = (index: number, patch: Partial<QuoteMaterial>) =>
    props.onChange(props.materials.map((m, i) => (i === index ? { ...m, ...patch } : m)))

  return (
    <div className={`space-y-2 ${props.highlight ? 'rounded-lg p-1 ring-2 ring-amber-400' : ''}`}>
      {props.materials.map((m, i) => (
        <div key={i} className="flex items-end gap-2">
          <div className="flex-1">
            <Field label={`Filamento ${i + 1}`}>
              <select className={inputCls} value={m.filamentId} onChange={(e) => set(i, { filamentId: e.target.value })}>
                {active.map((f) => (
                  <option key={f.id} value={f.id}>{filamentLabel(f)}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="w-28">
            <NumberInput label={`Gramas ${i + 1}`} value={m.grams} onChange={(grams) => set(i, { grams })} />
          </div>
          {props.materials.length > 1 && (
            <button
              type="button"
              aria-label={`Remover filamento ${i + 1}`}
              className={secondaryButtonCls}
              onClick={() => props.onChange(props.materials.filter((_, j) => j !== i))}
            >
              ×
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className={secondaryButtonCls}
        onClick={() => props.onChange([...props.materials, { filamentId: active[0]?.id ?? '', grams: 0 }])}
      >
        + cor
      </button>
    </div>
  )
}
```

`app/src/quote/ResultPanel.tsx`:
```tsx
import { formatBRL } from '../domain/money'
import type { CalcBreakdown } from '../domain/types'
import { MoneyInput } from '../ui/fields'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="text-xl font-semibold" data-testid={`stat-${label}`}>{value}</div>
    </div>
  )
}

export function ResultPanel(props: {
  breakdown: CalcBreakdown
  frozen: boolean
  overridden: boolean
  onFinalPrice: (cents: number) => void
  onResetFinal: () => void
}) {
  const b = props.breakdown
  return (
    <section aria-label="Resultado" className="grid grid-cols-2 gap-3 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
      <Stat label="Custo" value={formatBRL(b.totalCostCents)} />
      <Stat label="Preço sugerido" value={formatBRL(b.suggestedPriceCents)} />
      <div className="col-span-2">
        {props.frozen ? (
          <Stat label="Preço final" value={formatBRL(b.finalPriceCents)} />
        ) : (
          <MoneyInput label="Preço final" cents={b.finalPriceCents} onChange={props.onFinalPrice} />
        )}
        {props.overridden && !props.frozen && (
          <button type="button" className="mt-1 text-sm text-orange-600" onClick={props.onResetFinal}>
            Usar preço sugerido
          </button>
        )}
      </div>
      <Stat label="Lucro" value={`${formatBRL(b.profitCents)} (${b.effectiveMarginPct.toFixed(0)}%)`} />
    </section>
  )
}
```

`app/src/quote/QuickQuoteEditor.tsx`:
```tsx
import { useMemo, useState, type ReactNode } from 'react'
import { CalcError, calculateQuote } from '../calc/calculateQuote'
import { WARNING_LABELS, findWarnings } from '../calc/warnings'
import { formatBRL } from '../domain/money'
import { STATUS_LABELS, type CalcBreakdown, type Quote } from '../domain/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS } from '../parser/types'
import { Field, MoneyInput, NumberInput, TextInput, inputCls } from '../ui/fields'
import { applyParsedSlice, buildCalcInput, emptyForm, formFromQuote, type MissingField, type QuoteContext, type QuoteForm } from './form'
import { MaterialsEditor } from './MaterialsEditor'
import { ResultPanel } from './ResultPanel'

export interface EditorState {
  form: QuoteForm
  breakdown: CalcBreakdown | null
  frozen: boolean
}

export function QuickQuoteEditor({ ctx, initial, footer }: { ctx: QuoteContext; initial?: Quote; footer?: (s: EditorState) => ReactNode }) {
  const frozen = !!initial && initial.status !== 'draft'
  const [form, setForm] = useState<QuoteForm>(() => (initial ? formFromQuote(initial) : emptyForm(ctx)))
  const [missing, setMissing] = useState<MissingField[]>([])
  const [parseWarnings, setParseWarnings] = useState<string[]>([])

  const input = useMemo(() => buildCalcInput(form, ctx), [form, ctx])
  const { breakdown, error } = useMemo(() => {
    if (frozen && initial?.snapshot) return { breakdown: initial.snapshot.breakdown, error: null }
    if (!input) return { breakdown: null, error: 'Cadastre uma impressora e um canal de venda em Config.' }
    try {
      return { breakdown: calculateQuote(input), error: null }
    } catch (e) {
      return { breakdown: null, error: e instanceof CalcError ? e.message : 'Erro no cálculo.' }
    }
  }, [input, frozen, initial])
  const warnings = input && breakdown && !frozen ? findWarnings(input, breakdown) : []

  const update = (patch: Partial<QuoteForm>) => {
    setForm((f) => ({ ...f, ...patch }))
    setMissing((m) => m.filter((field) => !(field in patch)))
  }

  async function onFile(file: File) {
    const parsed = await parseSlicedFile(file)
    const result = applyParsedSlice(form, parsed, ctx)
    setForm(result.form)
    setMissing(result.missing)
    setParseWarnings(parsed.warnings)
  }

  return (
    <div className="space-y-4">
      {frozen && initial && (
        <div role="status" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          Orçamento {STATUS_LABELS[initial.status].toLowerCase()}: valores congelados. Duplique para editar.
        </div>
      )}

      <fieldset disabled={frozen} className="space-y-4">
        <label className="block cursor-pointer rounded-xl border-2 border-dashed border-zinc-300 p-4 text-center text-sm dark:border-zinc-700">
          Escolher arquivo fatiado (.gcode, .3mf, .gx)
          <input
            type="file"
            aria-label="Arquivo fatiado"
            accept=".gcode,.gco,.3mf,.gx"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void onFile(file)
            }}
          />
        </label>
        {parseWarnings.length > 0 && (
          <ul className="text-sm text-amber-700">
            {parseWarnings.map((w) => <li key={w}>{PARSE_WARNING_LABELS[w] ?? w}</li>)}
          </ul>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <TextInput label="Cliente" value={form.customer} onChange={(customer) => update({ customer })} />
          <TextInput label="Descrição" value={form.description} onChange={(description) => update({ description })} />
          <Field label="Impressora" highlight={missing.includes('printerId')}>
            <select className={inputCls} value={form.printerId} onChange={(e) => update({ printerId: e.target.value })}>
              {ctx.printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <TextInput
            label="Tempo de impressão"
            placeholder="4h20"
            value={form.hoursText}
            highlight={missing.includes('hoursText')}
            onChange={(hoursText) => update({ hoursText })}
          />
          <NumberInput label="Quantidade" value={form.quantity} onChange={(n) => update({ quantity: Math.max(1, Math.round(n)) })} />
          <Field label="Canal">
            <select className={inputCls} value={form.channelId} onChange={(e) => update({ channelId: e.target.value })}>
              {ctx.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>

        <MaterialsEditor
          materials={form.materials}
          filaments={ctx.filaments}
          highlight={missing.includes('materials')}
          onChange={(materials) => update({ materials })}
        />
      </fieldset>

      {error && <p role="alert" className="text-red-600">{error}</p>}
      {warnings.length > 0 && (
        <ul aria-label="Avisos" className="text-sm text-amber-700">
          {warnings.map((w) => <li key={w}>{WARNING_LABELS[w]}</li>)}
        </ul>
      )}

      {breakdown && (
        <ResultPanel
          breakdown={breakdown}
          frozen={frozen}
          overridden={form.finalPriceCents !== null}
          onFinalPrice={(finalPriceCents) => update({ finalPriceCents })}
          onResetFinal={() => update({ finalPriceCents: null })}
        />
      )}

      {breakdown && (
        <details className="rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
          <summary className="cursor-pointer text-sm">Ver detalhamento e ajustes</summary>
          <dl className="mt-3 grid grid-cols-2 gap-1 text-sm">
            <dt>Filamento</dt><dd>{formatBRL(breakdown.filamentCents)}</dd>
            <dt>Energia</dt><dd>{formatBRL(breakdown.energyCents)}</dd>
            <dt>Desgaste</dt><dd>{formatBRL(breakdown.wearCents)}</dd>
            <dt>Mão de obra</dt><dd>{formatBRL(breakdown.laborCents)}</dd>
            <dt>Custo unitário (com falhas)</dt><dd>{formatBRL(breakdown.unitCostCents)}</dd>
            <dt>Taxas do canal</dt><dd>{formatBRL(breakdown.commissionCents)}</dd>
          </dl>
          <fieldset disabled={frozen} className="mt-3 grid gap-3 md:grid-cols-2">
            <NumberInput
              label="Taxa de falha (%)"
              value={form.overrides.failureRatePct ?? ctx.settings.failureRatePct}
              onChange={(failureRatePct) => update({ overrides: { ...form.overrides, failureRatePct } })}
            />
            <NumberInput
              label="Margem (%)"
              value={form.overrides.marginPct ?? ctx.settings.marginPct}
              onChange={(marginPct) => update({ overrides: { ...form.overrides, marginPct } })}
            />
            <NumberInput label="Horas de mão de obra" value={form.laborHours} onChange={(laborHours) => update({ laborHours })} />
            <MoneyInput label="Embalagem" cents={form.packagingCents} onChange={(packagingCents) => update({ packagingCents })} />
            <MoneyInput label="Frete" cents={form.shippingCents} onChange={(shippingCents) => update({ shippingCents })} />
          </fieldset>
        </details>
      )}

      {footer?.({ form, breakdown, frozen })}
    </div>
  )
}
```

- [ ] **Step 8: Rodar e ver passar**

Run: `npx vitest run src/quote`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add app/src/quote
git commit -m "feat(quote): editor do orçamento rápido com leitura de arquivo"
```

---

### Task 14: Mercado, ações e tela do orçamento

**Files:**
- Create: `app/src/quote/record.ts`, `app/src/quote/quoteService.ts`, `app/src/quote/MarketPanel.tsx`, `app/src/quote/QuoteActions.tsx`
- Modify: `app/src/quote/QuickQuoteScreen.tsx` (substitui o stub)
- Test: `app/src/quote/record.test.ts`, `app/src/quote/quoteService.test.ts`, `app/src/quote/MarketPanel.test.tsx`, `app/src/quote/QuoteActions.test.tsx`

**Interfaces:**
- Consumes: `QuickQuoteEditor`, `QuoteForm`, `QuoteContext`, `filamentLabel` (Task 13); `searchMarket`, `OfflineError`, `positionVsMarket`, `referenceMedian`, `newMarketSearch` (Task 10); `buildWhatsAppText`, `whatsappUrl`, `generateQuotePdf`, `uploadQuotePdf`, `openExternal` (Task 11); `useOnline`, `useUserId`, `useSync`, `supabase` (Task 12); `repo` (Task 6)
- Produces:
  - `makeSnapshot(form, ctx, breakdown): QuoteSnapshot`, `newPublicToken(): string`, `buildQuoteRecord(form, ctx, breakdown, existing?, now?): Quote`, `duplicateQuote(q: Quote, now?): Quote`
  - `saveQuote(form, ctx, breakdown, existing?): Promise<Quote>`, `ensurePdf(q, settings, userId): Promise<Quote>`, `shareOnWhatsApp(q, settings, userId, online): Promise<Quote>`, `openPdf(q, settings, userId): Promise<Quote>`
  - `MarketPanel({ defaultKeywords, priceCents, online, search, onResults? })`, `QuoteActions({ online, frozen, onSave, onWhatsApp, onPdf, onDuplicate })`

- [ ] **Step 1: Escrever os testes de registro**

`app/src/quote/record.test.ts`:
```ts
import { expect, test } from 'vitest'
import { calculateQuote } from '../calc/calculateQuote'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import { buildCalcInput, emptyForm, type QuoteContext } from './form'
import { buildQuoteRecord, duplicateQuote } from './record'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', hoursText: '2h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 40 }] }
const breakdown = calculateQuote(buildCalcInput(form, ctx)!)

test('novo orçamento nasce rascunho com snapshot e token', () => {
  const q = buildQuoteRecord(form, ctx, breakdown, undefined, '2026-10-13T10:00:00.000Z')
  expect(q.status).toBe('draft')
  expect(q.printHours).toBe(2)
  expect(q.publicToken).toMatch(/^[0-9a-f]{32}$/)
  expect(q.createdAt).toBe('2026-10-13T10:00:00.000Z')
  expect(q.snapshot?.breakdown).toEqual(breakdown)
  expect(q.snapshot?.printerName).toBe(SEED_PRINTERS[0].name)
  expect(q.snapshot?.materials).toEqual([{ label: 'PLA Preto (Genérico)', grams: 40, pricePerKgCents: 10000 }])
  expect(q.snapshot?.marginPct).toBe(SEED_SETTINGS.marginPct)
})

test('regravar mantém id, token e data de criação e invalida o PDF', () => {
  const first = { ...buildQuoteRecord(form, ctx, breakdown, undefined, '2026-10-13T10:00:00.000Z'), pdfUrl: 'https://x.pdf' }
  const again = buildQuoteRecord({ ...form, id: first.id }, ctx, breakdown, first, '2026-10-13T11:00:00.000Z')
  expect(again.id).toBe(first.id)
  expect(again.publicToken).toBe(first.publicToken)
  expect(again.createdAt).toBe(first.createdAt)
  expect(again.pdfUrl).toBeNull()
})

test('duplicar cria rascunho novo', () => {
  const sent = { ...buildQuoteRecord(form, ctx, breakdown), status: 'sent' as const, pdfUrl: 'https://x.pdf' }
  const copy = duplicateQuote(sent, '2026-10-14T00:00:00.000Z')
  expect(copy.id).not.toBe(sent.id)
  expect(copy.publicToken).not.toBe(sent.publicToken)
  expect(copy.status).toBe('draft')
  expect(copy.pdfUrl).toBeNull()
  expect(copy.customer).toBe('Ana')
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/quote/record.test.ts`
Expected: FAIL (`Failed to resolve import "./record"`).

- [ ] **Step 3: Implementar registro**

`app/src/quote/record.ts`:
```ts
import { parseHoursInput } from '../domain/duration'
import { newId, nowIso } from '../domain/ids'
import { pricePerKgCents } from '../domain/money'
import type { CalcBreakdown, Quote, QuoteSnapshot } from '../domain/types'
import { filamentLabel, type QuoteContext, type QuoteForm } from './form'

export function makeSnapshot(form: QuoteForm, ctx: QuoteContext, breakdown: CalcBreakdown): QuoteSnapshot {
  return {
    breakdown,
    printerName: ctx.printers.find((p) => p.id === form.printerId)?.name ?? '',
    channelName: ctx.channels.find((c) => c.id === form.channelId)?.name ?? '',
    materials: form.materials.map((m) => {
      const f = ctx.filaments.find((x) => x.id === m.filamentId)
      return {
        label: f ? filamentLabel(f) : 'Filamento removido',
        grams: m.grams,
        pricePerKgCents: f ? pricePerKgCents(f.pricePaidCents, f.spoolWeightG) : 0,
      }
    }),
    energyCentsPerKwh: ctx.settings.energyCentsPerKwh,
    laborCentsPerHour: ctx.settings.laborCentsPerHour,
    failureRatePct: form.overrides.failureRatePct ?? ctx.settings.failureRatePct,
    marginPct: form.overrides.marginPct ?? ctx.settings.marginPct,
  }
}

export function newPublicToken(): string {
  return crypto.randomUUID().replace(/-/g, '')
}

export function buildQuoteRecord(form: QuoteForm, ctx: QuoteContext, breakdown: CalcBreakdown, existing?: Quote, now = nowIso()): Quote {
  return {
    id: existing?.id ?? form.id ?? newId(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deleted: false,
    status: existing?.status ?? 'draft',
    publicToken: existing?.publicToken ?? newPublicToken(),
    pdfUrl: null,
    customer: form.customer,
    description: form.description,
    quantity: form.quantity,
    channelId: form.channelId,
    printerId: form.printerId,
    printHours: parseHoursInput(form.hoursText) ?? 0,
    laborHours: form.laborHours,
    packagingCents: form.packagingCents,
    shippingCents: form.shippingCents,
    materials: form.materials,
    overrides: form.overrides,
    finalPriceCents: form.finalPriceCents,
    snapshot: makeSnapshot(form, ctx, breakdown),
  }
}

export function duplicateQuote(q: Quote, now = nowIso()): Quote {
  return { ...q, id: newId(), status: 'draft', publicToken: newPublicToken(), pdfUrl: null, createdAt: now, updatedAt: now }
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run src/quote/record.test.ts`
Expected: PASS.

- [ ] **Step 5: Escrever o teste do serviço**

`app/src/quote/quoteService.test.ts`:
```ts
import { beforeEach, expect, test, vi } from 'vitest'
import { calculateQuote } from '../calc/calculateQuote'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import { openExternal } from '../platform/openExternal'
import { uploadQuotePdf } from '../share/upload'
import { buildCalcInput, emptyForm, type QuoteContext } from './form'
import { saveQuote, shareOnWhatsApp } from './quoteService'

vi.mock('../platform/openExternal', () => ({ openExternal: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../share/upload', () => ({ uploadQuotePdf: vi.fn().mockResolvedValue('https://cdn/u1/t.pdf') }))
vi.mock('../cloud/supabase', () => ({ supabase: {} }))

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', hoursText: '1h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 20 }] }

beforeEach(async () => {
  vi.clearAllMocks()
  await db.delete()
  await db.open()
})

test('online: gera PDF, abre o WhatsApp com o link e marca como enviado', async () => {
  const draft = await saveQuote(form, ctx, calculateQuote(buildCalcInput(form, ctx)!))
  const sent = await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', true)
  expect(uploadQuotePdf).toHaveBeenCalledOnce()
  const url = vi.mocked(openExternal).mock.calls[0][0]
  expect(url.startsWith('https://wa.me/?text=')).toBe(true)
  expect(decodeURIComponent(url)).toContain('https://cdn/u1/t.pdf')
  expect(sent.status).toBe('sent')
  expect((await repo.quotes.get(draft.id))?.status).toBe('sent')
})

test('offline: envia só o texto, sem upload', async () => {
  const draft = await saveQuote(form, ctx, calculateQuote(buildCalcInput(form, ctx)!))
  await shareOnWhatsApp(draft, SEED_SETTINGS, 'u1', false)
  expect(uploadQuotePdf).not.toHaveBeenCalled()
  expect(decodeURIComponent(vi.mocked(openExternal).mock.calls[0][0])).not.toContain('Orçamento completo')
})
```

- [ ] **Step 6: Rodar e ver falhar**

Run: `npx vitest run src/quote/quoteService.test.ts`
Expected: FAIL (`Failed to resolve import "./quoteService"`).

- [ ] **Step 7: Implementar o serviço**

`app/src/quote/quoteService.ts`:
```ts
import { supabase } from '../cloud/supabase'
import { repo } from '../db/repo'
import type { CalcBreakdown, CostSettings, Quote } from '../domain/types'
import { openExternal } from '../platform/openExternal'
import { generateQuotePdf } from '../share/pdf'
import { uploadQuotePdf } from '../share/upload'
import { buildWhatsAppText, whatsappUrl } from '../share/whatsapp'
import type { QuoteContext, QuoteForm } from './form'
import { buildQuoteRecord } from './record'

const totalOf = (q: Quote) => q.snapshot?.breakdown.finalPriceCents ?? 0

export function saveQuote(form: QuoteForm, ctx: QuoteContext, breakdown: CalcBreakdown, existing?: Quote): Promise<Quote> {
  return repo.quotes.save(buildQuoteRecord(form, ctx, breakdown, existing))
}

export async function ensurePdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  if (q.pdfUrl) return q
  const blob = generateQuotePdf({
    headerName: settings.headerName,
    headerContact: settings.headerContact,
    customer: q.customer,
    description: q.description,
    quantity: q.quantity,
    finalPriceCents: totalOf(q),
    validityDays: settings.quoteValidityDays,
    createdAt: q.createdAt,
  })
  const pdfUrl = await uploadQuotePdf(supabase, userId, q.publicToken, blob)
  return repo.quotes.save({ ...q, pdfUrl })
}

export async function shareOnWhatsApp(q: Quote, settings: CostSettings, userId: string, online: boolean): Promise<Quote> {
  let quote = q
  if (online) {
    try {
      quote = await ensurePdf(quote, settings, userId)
    } catch {
      // Sem PDF: segue só com o texto, o orçamento não pode travar.
    }
  }
  await openExternal(
    whatsappUrl(
      buildWhatsAppText({
        headerName: settings.headerName,
        customer: quote.customer,
        description: quote.description,
        quantity: quote.quantity,
        finalPriceCents: totalOf(quote),
        validityDays: settings.quoteValidityDays,
        pdfUrl: quote.pdfUrl,
      }),
    ),
  )
  if (quote.status === 'draft') quote = await repo.quotes.save({ ...quote, status: 'sent' })
  return quote
}

export async function openPdf(q: Quote, settings: CostSettings, userId: string): Promise<Quote> {
  const quote = await ensurePdf(q, settings, userId)
  await openExternal(quote.pdfUrl!)
  return quote
}
```

- [ ] **Step 8: Rodar e ver passar**

Run: `npx vitest run src/quote/quoteService.test.ts`
Expected: PASS.

- [ ] **Step 9: Escrever os testes dos painéis**

`app/src/quote/MarketPanel.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { MarketSourceResult } from '../domain/types'
import { openExternal } from '../platform/openExternal'
import { MarketPanel } from './MarketPanel'

vi.mock('../platform/openExternal', () => ({ openExternal: vi.fn().mockResolvedValue(undefined) }))

const results: MarketSourceResult[] = [
  { source: 'mercadolivre', status: 'ok', summary: { minCents: 3000, medianCents: 5000, maxCents: 8000, count: 12 }, listings: [{ title: 'Vaso X', priceCents: 4990, url: 'https://ml/x' }], fallbackUrl: 'https://ml' },
  { source: 'shopee', status: 'blocked', summary: null, listings: [], fallbackUrl: 'https://shopee.com.br/search?keyword=vaso' },
]

test('compara usando a descrição quando o campo está vazio', async () => {
  const search = vi.fn().mockResolvedValue(results)
  const onResults = vi.fn()
  render(<MarketPanel defaultKeywords="vaso" priceCents={7000} online search={search} onResults={onResults} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  expect(search).toHaveBeenCalledWith('vaso')
  expect(onResults).toHaveBeenCalledWith('vaso', results)
  expect(await screen.findByTestId('market-position')).toHaveTextContent('acima do mercado')
  expect(screen.getByText(/12 anúncios/)).toBeInTheDocument()
})

test('Shopee bloqueada mostra o botão Ver na Shopee', async () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Ver na Shopee' }))
  expect(openExternal).toHaveBeenCalledWith('https://shopee.com.br/search?keyword=vaso')
})

test('offline desabilita a comparação', () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online={false} search={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Comparar' })).toBeDisabled()
  expect(screen.getByText('Comparação precisa de internet.')).toBeInTheDocument()
})
```

`app/src/quote/QuoteActions.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { QuoteActions } from './QuoteActions'

const handlers = () => ({ onSave: vi.fn().mockResolvedValue(undefined), onWhatsApp: vi.fn().mockResolvedValue(undefined), onPdf: vi.fn().mockResolvedValue(undefined), onDuplicate: vi.fn().mockResolvedValue(undefined) })

test('rascunho: salvar e enviar', async () => {
  const h = handlers()
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Enviar WhatsApp' }))
  expect(h.onSave).toHaveBeenCalledOnce()
  expect(h.onWhatsApp).toHaveBeenCalledOnce()
})

test('congelado: troca Salvar por Duplicar', () => {
  render(<QuoteActions online frozen {...handlers()} />)
  expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Duplicar' })).toBeInTheDocument()
})

test('offline: PDF desabilitado e aviso', () => {
  render(<QuoteActions online={false} frozen={false} {...handlers()} />)
  expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled()
  expect(screen.getByText(/WhatsApp vai só com o texto/)).toBeInTheDocument()
})

test('erro aparece para o usuário', async () => {
  const h = { ...handlers(), onPdf: vi.fn().mockRejectedValue(new Error('Falha no upload')) }
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'PDF' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Falha no upload')
})
```

- [ ] **Step 10: Rodar e ver falhar**

Run: `npx vitest run src/quote/MarketPanel.test.tsx src/quote/QuoteActions.test.tsx`
Expected: FAIL (módulos não encontrados).

- [ ] **Step 11: Implementar painéis e tela**

`app/src/quote/MarketPanel.tsx`:
```tsx
import { useState } from 'react'
import { formatBRL } from '../domain/money'
import type { MarketSource, MarketSourceResult } from '../domain/types'
import { OfflineError, positionVsMarket, referenceMedian, type MarketPosition } from '../market/marketClient'
import { openExternal } from '../platform/openExternal'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'

const SOURCE_NAMES: Record<MarketSource, string> = { mercadolivre: 'Mercado Livre', shopee: 'Shopee' }
const SOURCE_CTA: Record<MarketSource, string> = { mercadolivre: 'Ver no Mercado Livre', shopee: 'Ver na Shopee' }
const POSITION_LABELS: Record<MarketPosition, string> = {
  below: 'Seu preço está abaixo do mercado',
  within: 'Seu preço está na faixa do mercado',
  above: 'Seu preço está acima do mercado',
}
const STATUS_TEXT = { blocked: 'Busca automática bloqueada.', empty: 'Nenhum anúncio encontrado.', error: 'Indisponível agora.' }

function SourceBlock({ result }: { result: MarketSourceResult }) {
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{SOURCE_NAMES[result.source]}</h3>
      {result.summary ? (
        <p className="text-sm">
          {formatBRL(result.summary.minCents)} – {formatBRL(result.summary.maxCents)} · mediana {formatBRL(result.summary.medianCents)} ({result.summary.count} anúncios)
        </p>
      ) : (
        <p className="text-sm text-zinc-500">{STATUS_TEXT[result.status as keyof typeof STATUS_TEXT] ?? ''}</p>
      )}
      {result.status !== 'ok' && (
        <button type="button" className={secondaryButtonCls} onClick={() => void openExternal(result.fallbackUrl)}>
          {SOURCE_CTA[result.source]}
        </button>
      )}
      {result.listings.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">Ver {result.listings.length} anúncios</summary>
          <ul className="mt-1 space-y-1">
            {result.listings.map((l, i) => (
              <li key={`${i}-${l.url}`}>
                <button type="button" className="text-left text-sm underline" onClick={() => void openExternal(l.url)}>
                  {formatBRL(l.priceCents)} — {l.title}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

export function MarketPanel(props: {
  defaultKeywords: string
  priceCents: number
  online: boolean
  search: (keywords: string) => Promise<MarketSourceResult[]>
  onResults?: (keywords: string, results: MarketSourceResult[]) => void
}) {
  const [keywords, setKeywords] = useState('')
  const [results, setResults] = useState<MarketSourceResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const median = results ? referenceMedian(results) : null

  async function compare() {
    const k = (keywords || props.defaultKeywords).trim()
    if (!k) {
      setError('Escreva o que pesquisar (ou preencha a descrição).')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await props.search(k)
      setResults(r)
      props.onResults?.(k, r)
    } catch (e) {
      setError(e instanceof OfflineError ? 'Sem internet.' : 'Não foi possível pesquisar agora.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Mercado" className="space-y-3 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
      <div className="flex gap-2">
        <input
          aria-label="Palavras-chave"
          className={inputCls}
          placeholder={props.defaultKeywords || 'ex.: suporte de headset'}
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
        />
        <button type="button" className={buttonCls} disabled={!props.online || busy} onClick={() => void compare()}>
          Comparar
        </button>
      </div>
      {!props.online && <p className="text-xs text-zinc-500">Comparação precisa de internet.</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {median !== null && (
        <p data-testid="market-position" className="text-sm font-medium">
          {POSITION_LABELS[positionVsMarket(props.priceCents, median)]} (mediana {formatBRL(median)})
        </p>
      )}
      {results?.map((r) => <SourceBlock key={r.source} result={r} />)}
    </section>
  )
}
```

`app/src/quote/QuoteActions.tsx`:
```tsx
import { useState } from 'react'
import { buttonCls, secondaryButtonCls } from '../ui/fields'

type Handler = () => Promise<void>

export function QuoteActions(props: { online: boolean; frozen: boolean; onSave: Handler; onWhatsApp: Handler; onPdf: Handler; onDuplicate: Handler }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = (fn: Handler) => async () => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Algo deu errado.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonCls} disabled={busy} onClick={run(props.onWhatsApp)}>Enviar WhatsApp</button>
        <button type="button" className={secondaryButtonCls} disabled={busy || !props.online} onClick={run(props.onPdf)}>PDF</button>
        {props.frozen ? (
          <button type="button" className={secondaryButtonCls} disabled={busy} onClick={run(props.onDuplicate)}>Duplicar</button>
        ) : (
          <button type="button" className={secondaryButtonCls} disabled={busy} onClick={run(props.onSave)}>Salvar</button>
        )}
      </div>
      {!props.online && (
        <p className="text-xs text-zinc-500">Offline: o WhatsApp vai só com o texto. PDF e link ficam para quando houver internet.</p>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
```

`app/src/quote/QuickQuoteScreen.tsx` (substitui o stub):
```tsx
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useParams } from 'react-router-dom'
import { useUserId } from '../app/session'
import { useSync } from '../app/SyncProvider'
import { useOnline } from '../app/useOnline'
import { supabase } from '../cloud/supabase'
import { repo } from '../db/repo'
import type { Quote } from '../domain/types'
import { newMarketSearch, searchMarket } from '../market/marketClient'
import { MarketPanel } from './MarketPanel'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { QuoteActions } from './QuoteActions'
import { openPdf, saveQuote, shareOnWhatsApp } from './quoteService'
import { duplicateQuote } from './record'
import { useQuoteContext } from './useQuoteContext'

export function QuickQuoteScreen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const online = useOnline()
  const userId = useUserId()
  const { requestSync } = useSync()
  const ctx = useQuoteContext()
  const quote = useLiveQuery(async () => (id ? ((await repo.quotes.get(id)) ?? null) : null), [id])

  if (!ctx || quote === undefined) return <p>Carregando…</p>
  if (id && quote === null) return <p>Orçamento não encontrado.</p>
  const existing = quote ?? undefined

  const after = (q: Quote) => {
    void requestSync()
    if (q.id !== id) navigate(`/orcamento/${q.id}`, { replace: true })
  }

  return (
    <QuickQuoteEditor
      key={existing ? `${existing.id}:${existing.status}` : 'new'}
      ctx={ctx}
      initial={existing}
      footer={({ form, breakdown, frozen }) => {
        if (!breakdown) return null
        const persist = () => (frozen && existing ? Promise.resolve(existing) : saveQuote(form, ctx, breakdown, existing))
        return (
          <>
            <MarketPanel
              defaultKeywords={form.description}
              priceCents={breakdown.finalPriceCents}
              online={online}
              search={(k) => searchMarket(k, (name, options) => supabase.functions.invoke(name, options), online)}
              onResults={(k, r) => void repo.marketSearches.save(newMarketSearch(k, r, existing?.id ?? null))}
            />
            <QuoteActions
              online={online}
              frozen={frozen}
              onSave={async () => after(await persist())}
              onWhatsApp={async () => after(await shareOnWhatsApp(await persist(), ctx.settings, userId, online))}
              onPdf={async () => after(await openPdf(await persist(), ctx.settings, userId))}
              onDuplicate={async () => {
                if (existing) after(await repo.quotes.save(duplicateQuote(existing)))
              }}
            />
          </>
        )
      }}
    />
  )
}
```

- [ ] **Step 12: Rodar todos os testes e o build**

Run: `npm test && npm run lint && npm run build`
Expected: todos PASS, lint ok, build ok.

- [ ] **Step 13: Verificação manual (Supabase + função publicada)**

Run: `npm run dev` e faça login.
Expected: preencher gramas e tempo mostra o preço. "Comparar" mostra Mercado Livre (e Shopee, ou o botão "Ver na Shopee"). "Enviar WhatsApp" abre o wa.me com o link do PDF, e o PDF abre sem login numa aba anônima. O orçamento aparece em `records` no Supabase.

- [ ] **Step 14: Commit**

```bash
git add app/src/quote
git commit -m "feat(quote): comparação de mercado, WhatsApp/PDF e tela do orçamento"
```

---

### Task 15: Telas de Orçamentos, Filamentos e Configurações

**Files:**
- Modify: `app/src/quotes/QuotesScreen.tsx`, `app/src/filaments/FilamentsScreen.tsx`, `app/src/settings/SettingsScreen.tsx` (substituem os stubs)
- Test: `app/src/quotes/QuotesScreen.test.tsx`, `app/src/filaments/FilamentsScreen.test.tsx`, `app/src/settings/SettingsScreen.test.tsx`

**Interfaces:**
- Consumes: `repo`, `db`, `ensureSeeds`, `SETTINGS_ID` (Task 6); `duplicateQuote` (Task 14); `filamentLabel` (Task 13); campos (Task 12); `formatBRL`, `pricePerKgCents`, `STATUS_LABELS`, `newId` (Task 2)
- Produces: `filterQuotes(quotes: Quote[], term: string): Quote[]`, `QuotesScreen()`, `FilamentsScreen()`, `SettingsScreen({ onLogout? })`

- [ ] **Step 1: Escrever os testes**

`app/src/quotes/QuotesScreen.test.tsx`:
```tsx
import { expect, test } from 'vitest'
import type { Quote } from '../domain/types'
import { filterQuotes } from './QuotesScreen'

const q = (id: string, customer: string, description: string, createdAt: string) =>
  ({ id, customer, description, createdAt }) as Quote

test('filtra por cliente ou descrição e ordena do mais novo', () => {
  const list = [q('1', 'Ana', 'Vaso', '2026-10-01'), q('2', 'Bruno', 'Suporte', '2026-10-03'), q('3', 'Carla', 'Vaso grande', '2026-10-02')]
  expect(filterQuotes(list, '').map((x) => x.id)).toEqual(['2', '3', '1'])
  expect(filterQuotes(list, 'vaso').map((x) => x.id)).toEqual(['3', '1'])
  expect(filterQuotes(list, 'BRU').map((x) => x.id)).toEqual(['2'])
})
```

`app/src/filaments/FilamentsScreen.test.tsx`:
```tsx
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { FilamentsScreen } from './FilamentsScreen'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

test('cadastra um filamento e mostra o preço por kg', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  await userEvent.type(screen.getByLabelText('Cor'), 'Azul')
  await userEvent.clear(screen.getByLabelText('Preço pago'))
  await userEvent.type(screen.getByLabelText('Preço pago'), '120,00')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  const item = await screen.findByText(/PLA Azul \(Voolt\)/)
  expect(norm(item.textContent)).toContain('R$ 120,00/kg')
})

test('arquivar tira da lista', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Arquivar' }))
  await waitFor(() => expect(screen.queryByText(/Voolt/)).toBeNull())
})
```

`app/src/settings/SettingsScreen.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SETTINGS_ID, ensureSeeds } from '../db/seeds'
import { SettingsScreen } from './SettingsScreen'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeds(db)
})

test('salva a tarifa de energia', async () => {
  render(<SettingsScreen />)
  const tarifa = await screen.findByLabelText('Tarifa de energia (R$/kWh)')
  await userEvent.clear(tarifa)
  await userEvent.type(tarifa, '1,10')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await vi.waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(110))
})

test('lista impressoras e canais iniciais e chama sair', async () => {
  const onLogout = vi.fn()
  render(<SettingsScreen onLogout={onLogout} />)
  expect(await screen.findByDisplayValue('Flashforge AD5X')).toBeInTheDocument()
  expect(screen.getByDisplayValue('Mercado Livre (Clássico)')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  expect(onLogout).toHaveBeenCalled()
})
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run src/quotes src/filaments src/settings`
Expected: FAIL (`filterQuotes` não exportado; textos não encontrados nos stubs).

- [ ] **Step 3: Implementar as telas**

`app/src/quotes/QuotesScreen.tsx`:
```tsx
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { repo } from '../db/repo'
import { formatBRL } from '../domain/money'
import { STATUS_LABELS, type Quote, type QuoteStatus } from '../domain/types'
import { duplicateQuote } from '../quote/record'
import { inputCls, secondaryButtonCls } from '../ui/fields'

export function filterQuotes(quotes: Quote[], term: string): Quote[] {
  const t = term.trim().toLowerCase()
  return quotes
    .filter((q) => !t || q.customer.toLowerCase().includes(t) || q.description.toLowerCase().includes(t))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function QuotesScreen() {
  const quotes = useLiveQuery(() => repo.quotes.list(), []) ?? []
  const [term, setTerm] = useState('')
  const navigate = useNavigate()

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Orçamentos</h1>
      <input aria-label="Buscar" placeholder="Buscar por cliente ou descrição" className={inputCls} value={term} onChange={(e) => setTerm(e.target.value)} />
      {quotes.length === 0 && <p className="text-zinc-500">Nenhum orçamento ainda.</p>}
      <ul className="space-y-2">
        {filterQuotes(quotes, term).map((q) => (
          <li key={q.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900">
            <Link to={`/orcamento/${q.id}`} className="min-w-0 flex-1">
              <div className="truncate font-medium">{q.description || 'Sem descrição'}</div>
              <div className="text-sm text-zinc-500">
                {q.customer || '—'} · {new Date(q.createdAt).toLocaleDateString('pt-BR')} · {q.snapshot ? formatBRL(q.snapshot.breakdown.finalPriceCents) : '—'}
              </div>
            </Link>
            <select
              aria-label={`Status de ${q.description || q.id}`}
              className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-zinc-700"
              value={q.status}
              onChange={(e) => void repo.quotes.save({ ...q, status: e.target.value as QuoteStatus })}
            >
              {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button
              type="button"
              className={secondaryButtonCls}
              onClick={async () => {
                const copy = await repo.quotes.save(duplicateQuote(q))
                navigate(`/orcamento/${copy.id}`)
              }}
            >
              Duplicar
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

`app/src/filaments/FilamentsScreen.tsx`:
```tsx
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import { formatBRL, pricePerKgCents } from '../domain/money'
import type { Filament } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, secondaryButtonCls } from '../ui/fields'

const blank = (): Filament => ({
  id: newId(), brand: '', type: 'PLA', colorName: '', colorHex: '#000000',
  pricePaidCents: 0, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false,
})

function FilamentForm({ value, onSave, onCancel }: { value: Filament; onSave: (f: Filament) => Promise<void>; onCancel: () => void }) {
  const [f, setF] = useState(value)
  return (
    <form
      aria-label="Filamento"
      className="grid gap-3 rounded-xl bg-white p-4 shadow-sm md:grid-cols-2 dark:bg-zinc-900"
      onSubmit={(e) => {
        e.preventDefault()
        void onSave(f)
      }}
    >
      <TextInput label="Marca" value={f.brand} onChange={(brand) => setF({ ...f, brand })} />
      <TextInput label="Tipo" value={f.type} onChange={(type) => setF({ ...f, type })} />
      <TextInput label="Cor" value={f.colorName} onChange={(colorName) => setF({ ...f, colorName })} />
      <Field label="Cor (amostra)">
        <input type="color" className="h-10 w-full" value={f.colorHex} onChange={(e) => setF({ ...f, colorHex: e.target.value })} />
      </Field>
      <MoneyInput label="Preço pago" cents={f.pricePaidCents} onChange={(pricePaidCents) => setF({ ...f, pricePaidCents })} />
      <NumberInput label="Peso do rolo (g)" value={f.spoolWeightG} onChange={(spoolWeightG) => setF({ ...f, spoolWeightG })} />
      <div className="flex gap-2 md:col-span-2">
        <button className={buttonCls}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}

export function FilamentsScreen() {
  const filaments = useLiveQuery(() => repo.filaments.list(), []) ?? []
  const [editing, setEditing] = useState<Filament | null>(null)

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Filamentos</h1>
        <button type="button" className={buttonCls} onClick={() => setEditing(blank())}>Novo filamento</button>
      </div>
      {editing && (
        <FilamentForm
          key={editing.id}
          value={editing}
          onCancel={() => setEditing(null)}
          onSave={async (f) => {
            await repo.filaments.save(f)
            setEditing(null)
          }}
        />
      )}
      <ul className="space-y-2">
        {filaments.filter((f) => !f.archived).map((f) => (
          <li key={f.id} className="flex items-center gap-3 rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900">
            <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border border-zinc-300" style={{ background: f.colorHex }} />
            <span className="flex-1">
              {filamentLabel(f)} · {formatBRL(pricePerKgCents(f.pricePaidCents, f.spoolWeightG))}/kg
            </span>
            <button type="button" className={secondaryButtonCls} onClick={() => setEditing(f)}>Editar</button>
            <button type="button" className={secondaryButtonCls} onClick={() => void repo.filaments.save({ ...f, archived: true })}>Arquivar</button>
          </li>
        ))}
      </ul>
    </div>
  )
}
```

`app/src/settings/SettingsScreen.tsx`:
```tsx
import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import { newId } from '../domain/ids'
import type { CostSettings, PrinterProfile, SalesChannel } from '../domain/types'
import { MoneyInput, NumberInput, TextInput, buttonCls, secondaryButtonCls } from '../ui/fields'

const card = 'grid gap-3 rounded-xl bg-white p-4 shadow-sm md:grid-cols-2 dark:bg-zinc-900'

function CostForm({ initial }: { initial: CostSettings }) {
  const [s, setS] = useState(initial)
  const [saved, setSaved] = useState(false)
  const set = (patch: Partial<CostSettings>) => {
    setS({ ...s, ...patch })
    setSaved(false)
  }
  return (
    <form
      className={card}
      onSubmit={async (e) => {
        e.preventDefault()
        await repo.settings.save(s)
        setSaved(true)
      }}
    >
      <MoneyInput label="Tarifa de energia (R$/kWh)" cents={s.energyCentsPerKwh} onChange={(energyCentsPerKwh) => set({ energyCentsPerKwh })} />
      <MoneyInput label="Valor da sua hora (R$)" cents={s.laborCentsPerHour} onChange={(laborCentsPerHour) => set({ laborCentsPerHour })} />
      <NumberInput label="Taxa de falha (%)" value={s.failureRatePct} onChange={(failureRatePct) => set({ failureRatePct })} />
      <NumberInput label="Margem padrão (%)" value={s.marginPct} onChange={(marginPct) => set({ marginPct })} />
      <MoneyInput label="Embalagem padrão" cents={s.packagingCents} onChange={(packagingCents) => set({ packagingCents })} />
      <NumberInput label="Validade do orçamento (dias)" value={s.quoteValidityDays} onChange={(quoteValidityDays) => set({ quoteValidityDays })} />
      <TextInput label="Nome no orçamento" value={s.headerName} onChange={(headerName) => set({ headerName })} />
      <TextInput label="Contato no orçamento" value={s.headerContact} onChange={(headerContact) => set({ headerContact })} />
      <div className="flex items-center gap-3 md:col-span-2">
        <button className={buttonCls}>Salvar custos</button>
        {saved && <span className="text-sm text-green-700">Salvo.</span>}
      </div>
    </form>
  )
}

function PrinterRow({ printer }: { printer: PrinterProfile }) {
  const [p, setP] = useState(printer)
  return (
    <form aria-label={`Impressora ${printer.name}`} className={card} onSubmit={(e) => { e.preventDefault(); void repo.printers.save(p) }}>
      <TextInput label="Nome" value={p.name} onChange={(name) => setP({ ...p, name })} />
      <NumberInput label="Potência média (W)" value={p.powerW} onChange={(powerW) => setP({ ...p, powerW })} />
      <MoneyInput label="Valor de compra" cents={p.purchaseCents} onChange={(purchaseCents) => setP({ ...p, purchaseCents })} />
      <NumberInput label="Vida útil (h)" value={p.lifeHours} onChange={(lifeHours) => setP({ ...p, lifeHours })} />
      <MoneyInput label="Manutenção por hora" cents={p.maintenanceCentsPerHour} onChange={(maintenanceCentsPerHour) => setP({ ...p, maintenanceCentsPerHour })} />
      <div className="flex items-end gap-2">
        <button className={buttonCls}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => void repo.printers.remove(p.id)}>Remover</button>
      </div>
    </form>
  )
}

function ChannelRow({ channel }: { channel: SalesChannel }) {
  const [c, setC] = useState(channel)
  return (
    <form aria-label={`Canal ${channel.name}`} className={card} onSubmit={(e) => { e.preventDefault(); void repo.channels.save(c) }}>
      <TextInput label="Nome" value={c.name} onChange={(name) => setC({ ...c, name })} />
      <NumberInput label="Comissão (%)" value={c.commissionPct} onChange={(commissionPct) => setC({ ...c, commissionPct })} />
      <MoneyInput label="Taxa fixa por venda" cents={c.fixedFeeCents} onChange={(fixedFeeCents) => setC({ ...c, fixedFeeCents })} />
      <div className="flex items-end gap-2">
        <button className={buttonCls}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => void repo.channels.remove(c.id)}>Remover</button>
      </div>
    </form>
  )
}

export function SettingsScreen({ onLogout }: { onLogout?: () => void }) {
  const settings = useLiveQuery(() => repo.settings.get(SETTINGS_ID), [])
  const printers = useLiveQuery(() => repo.printers.list(), []) ?? []
  const channels = useLiveQuery(() => repo.channels.list(), []) ?? []
  if (!settings) return <p>Carregando…</p>

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Custos</h2>
        <CostForm initial={settings} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Impressoras</h2>
        {printers.map((p) => <PrinterRow key={p.id} printer={p} />)}
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={() => void repo.printers.save({ id: newId(), name: 'Nova impressora', powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50, updatedAt: '', deleted: false })}
        >
          Adicionar impressora
        </button>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Canais de venda</h2>
        <p className="text-xs text-zinc-500">Confira as taxas atuais de cada marketplace: elas mudam com frequência.</p>
        {channels.map((c) => <ChannelRow key={c.id} channel={c} />)}
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={() => void repo.channels.save({ id: newId(), name: 'Novo canal', commissionPct: 0, fixedFeeCents: 0, updatedAt: '', deleted: false })}
        >
          Adicionar canal
        </button>
      </section>

      {onLogout && (
        <button type="button" className={secondaryButtonCls} onClick={onLogout}>Sair</button>
      )}
    </div>
  )
}
```

- [ ] **Step 4: Rodar tudo**

Run: `npm test && npm run lint && npm run build`
Expected: todos PASS, lint ok, build ok.

- [ ] **Step 5: Commit**

```bash
git add app/src/quotes app/src/filaments app/src/settings
git commit -m "feat(app): telas de orçamentos, filamentos e configurações"
```

---

### Task 16: Empacotamento (Windows + Android) e CI

**Files:**
- Create: `app/src-tauri/` (via `tauri init`), `app/capacitor.config.ts` (via `cap init`), `app/android/` (via `cap add`), `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `docs/release-checklist.md`
- Modify: `app/package.json` (devDeps/scripts), `app/src-tauri/tauri.conf.json` (identifier)

**Interfaces:**
- Consumes: app completo (Tasks 1–15)
- Produces: `PrintHub_0.1.0_x64-setup.exe` (NSIS) e `app-debug.apk`. CI roda testes a cada push e gera os instaláveis em tags `v*`.

- [ ] **Step 1: Pré-requisitos (uma vez, no PC do Pedro)**

Run:
```bash
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install Google.AndroidStudio
```
Expected: `rustc --version` responde. No Android Studio, abra uma vez e instale o SDK padrão (o JDK vem junto).

- [ ] **Step 2: Tauri (Windows)**

Run (em `app/`):
```bash
npm i -D @tauri-apps/cli
npx tauri init --ci --app-name PrintHub --window-title PrintHub --frontend-dist ../dist --dev-url http://localhost:5173 --before-dev-command "npm run dev" --before-build-command "npm run build"
npx tauri add opener
```
Em `app/src-tauri/tauri.conf.json`, defina `"identifier": "com.pietro.printhub"`. Em `app/package.json` → `"scripts"`, adicione `"tauri": "tauri"`.

- [ ] **Step 3: Testar o app de PC**

Run: `npx tauri dev`
Expected: abre a janela PrintHub, o login funciona e "Enviar WhatsApp" abre o navegador/WhatsApp Desktop.

Run: `npx tauri build`
Expected: gera `app/src-tauri/target/release/bundle/nsis/PrintHub_0.1.0_x64-setup.exe`.

- [ ] **Step 4: Capacitor (Android)**

Run (em `app/`):
```bash
npm i -D @capacitor/cli
npm i @capacitor/android
npx cap init PrintHub com.pietro.printhub --web-dir dist
npx cap add android
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```
Expected: `app/android/app/build/outputs/apk/debug/app-debug.apk`. Instale no celular (USB com `adb install`, ou mande o arquivo para o celular e abra) e faça login.

- [ ] **Step 5: CI**

`.github/workflows/ci.yml`:
```yaml
name: CI
on:
  push:
  pull_request:

jobs:
  app:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: app
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: app/package-lock.json
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm run build

  cloud:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: denoland/setup-deno@v2
        with:
          deno-version: v2.x
      - run: deno test cloud/supabase/functions/_shared
      - run: deno check cloud/supabase/functions/market-search/index.ts
```

`.github/workflows/release.yml`:
```yaml
name: Release
on:
  push:
    tags: ['v*']

env:
  VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}
  VITE_SUPABASE_ANON_KEY: ${{ secrets.VITE_SUPABASE_ANON_KEY }}

jobs:
  windows:
    runs-on: windows-latest
    defaults:
      run:
        working-directory: app
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: app/package-lock.json
      - uses: dtolnay/rust-toolchain@stable
      - uses: swatinem/rust-cache@v2
        with:
          workspaces: app/src-tauri
      - run: npm ci
      - run: npx tauri build
      - uses: actions/upload-artifact@v4
        with:
          name: printhub-windows
          path: app/src-tauri/target/release/bundle/nsis/*.exe

  android:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: app
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: app/package-lock.json
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: 21
      - run: npm ci
      - run: npm run build
      - run: npx cap sync android
      - run: ./gradlew assembleDebug
        working-directory: app/android
      - uses: actions/upload-artifact@v4
        with:
          name: printhub-android
          path: app/android/app/build/outputs/apk/debug/app-debug.apk
```

- [ ] **Step 6: Roteiro manual de release**

`docs/release-checklist.md`:
```markdown
# Checklist de release

1. `cd app && npm test && npm run lint` sem falhas.
2. Atualize a versão em `app/package.json` e `app/src-tauri/tauri.conf.json`.
3. `git tag vX.Y.Z && git push --tags` e aguarde o workflow **Release**.
4. Baixe os artefatos `printhub-windows` e `printhub-android` da execução.
5. PC: instale o `.exe`, faça login, escolha um `.gcode` real e confira o preço.
6. Celular: instale o `.apk`, faça login e confira que o orçamento do passo 5 aparece.
7. No celular: "Comparar" → "Enviar WhatsApp". A mensagem chega com o link, e o PDF abre sem login.
8. Modo avião no celular: gere um orçamento e envie pelo WhatsApp (só texto). Desligue o modo avião e confira que ele aparece no PC.
9. Critério de pronto: do celular, escolher arquivo → preço → comparar → WhatsApp em menos de 1 minuto.
```

- [ ] **Step 7: Commit e push**

```bash
cd ..
git add app .github docs/release-checklist.md
git commit -m "build: empacotamento Tauri/Capacitor e workflows de CI e release"
git push
```
Expected: o workflow **CI** fica verde no GitHub.

---

## Cobertura da spec (auto-revisão)

| Spec | Task |
|---|---|
| 3.1 App React + Tauri + Capacitor, fala só com a nuvem, armazenamento local | 1, 6, 12, 16 |
| 3.2 Supabase: `records`, `push_records`, auth, bucket de PDFs, `market-search` | 7, 8, 9 |
| 4 Modelo de dados | 2, 6 |
| 5 Motor de cálculo (fórmula, centavos, comissão ≥ 100% inválida, preço final editável, detalhamento) | 3, 13 |
| 6 Leitor de arquivos (Orca/Flash Studio/Cura, 3mf, .gx, nunca bloqueia, fixtures) | 4, 5 |
| 7.1 Telas (orçamento rápido, lista, filamentos, config, link público) | 13, 14, 15 |
| 7.2 Comparação ML (API) + Shopee (melhor esforço + "Ver na Shopee"), IQR, salvo em `market_search` | 9, 10, 14 |
| 7.3 Offline e sincronização (LWW, fila) | 6, 8, 12, 14 |
| 7.4 Erros (parcial + destaque, avisos, falhas de marketplace, congelamento, duplicar) | 3, 5, 13, 14, 15 |
| 7.5 Testes e CI | todas + 16 |
| 7.6 Critério de pronto | 16 (checklist) |
