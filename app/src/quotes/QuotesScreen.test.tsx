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
