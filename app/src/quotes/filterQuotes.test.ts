import { expect, test } from 'vitest'
import type { Quote } from '../domain/types'
import { filterQuotes } from './filterQuotes'

const q = (id: string, customer: string, description: string, createdAt: string) =>
  ({ id, customer, description, createdAt }) as Quote

test('filtra por cliente ou descrição e ordena do mais novo', () => {
  const list = [q('1', 'Ana', 'Vaso', '2026-10-01'), q('2', 'Bruno', 'Suporte', '2026-10-03'), q('3', 'Carla', 'Vaso grande', '2026-10-02')]
  expect(filterQuotes(list, '').map((x) => x.id)).toEqual(['2', '3', '1'])
  expect(filterQuotes(list, 'vaso').map((x) => x.id)).toEqual(['3', '1'])
  expect(filterQuotes(list, 'BRU').map((x) => x.id)).toEqual(['2'])
})

test('encontra pelo nome de qualquer item', () => {
  const item = (name: string) => ({ id: name, name, printerId: '', printHours: 0, laborHours: 0, quantity: 1, materials: [], unitPriceCents: null })
  const multi = { ...q('9', 'Dani', '', '2026-10-05'), items: [item('Pé'), item('Tampa')] } as Quote
  expect(filterQuotes([multi, q('1', 'Ana', 'Vaso', '2026-10-01')], 'tampa').map((x) => x.id)).toEqual(['9'])
})

test('encontra por descrição e por qualquer item num orçamento com 2 itens', () => {
  const item = (name: string) => ({ id: name, name, printerId: '', printHours: 0, laborHours: 0, quantity: 1, materials: [], unitPriceCents: null })
  const kit = { ...q('7', 'Eva', 'Kit Natal', '2026-10-05'), items: [item('Pé'), item('Tampo')] } as Quote
  expect(filterQuotes([kit], 'natal').map((x) => x.id)).toEqual(['7'])
  expect(filterQuotes([kit], 'tampo').map((x) => x.id)).toEqual(['7'])
})
