import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { emptyForm, type QuoteContext } from './form'
import type { ImportRow } from './importFiles'
import { applyImport, rowsToItems } from './mergeImport'
import { TEST_PRINTERS } from '../test/fixtures'

const PLA = 'seed-filament-pla'
const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const file = new File(['x'], 'a.stl')
const row = (p: Partial<ImportRow> & { id: string }): ImportRow => ({
  file, name: p.id, quantity: 1, kind: 'sliced', materials: [{ filamentId: PLA, grams: 10 }], hours: 1, estimated: false, ...p,
})

test('separados: um item por linha, com nome, horas, quantidade e gramas por unidade', () => {
  const items = rowsToItems([row({ id: 'a', name: 'Vaso', hours: 2.5, quantity: 3 }), row({ id: 'b', name: 'Tampa', kind: 'model', estimated: true })], 'separate', '', ctx)
  expect(items).toHaveLength(2)
  expect(items[0]).toMatchObject({ id: 'a', name: 'Vaso', hoursText: '2h30', quantity: 3, estimated: false, printerId: TEST_PRINTERS[0].id, unitPriceCents: null })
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

test.each([
  ['impressora diferente', { printerId: 'outra' }],
  ['mão de obra', { laborHours: 1 }],
  ['preço manual', { unitPriceCents: 5000 }],
  ['quantidade', { quantity: 3 }],
])('item único com %s preenchido não é apagado pela importação', (_n, patch) => {
  const base = emptyForm(ctx)
  const filled = { ...base, items: [{ ...base.items[0], ...patch }] }
  const { form: next } = applyImport(filled, [row({ id: 'a' })], 'separate', '', ctx)
  expect(next.items).toHaveLength(2)
  expect(next.items[0]).toMatchObject(patch)
})

test('printerId: itens separados e o item único nascem na impressora informada', () => {
  const second = TEST_PRINTERS[1].id
  const sep = rowsToItems([row({ id: 'a' }), row({ id: 'b' })], 'separate', '', ctx, second)
  expect(sep.map((i) => i.printerId)).toEqual([second, second])
  const one = rowsToItems([row({ id: 'a' }), row({ id: 'b' })], 'single', 'Kit', ctx, second)
  expect(one[0].printerId).toBe(second)
  expect(rowsToItems([row({ id: 'a' })], 'separate', '', ctx)[0].printerId).toBe(TEST_PRINTERS[0].id)
})

test('applyImport repassa o printerId aos itens criados', () => {
  const second = TEST_PRINTERS[1].id
  const { form } = applyImport(emptyForm(ctx), [row({ id: 'a' })], 'separate', '', ctx, second)
  expect(form.items[0].printerId).toBe(second)
})
