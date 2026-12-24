import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Part, ProjectStatus } from '../domain/types'
import { newProject } from '../project/record'
import { markPrinting, printTools } from './printActions'
import { TEST_PRINTERS } from '../test/fixtures'

const part = (id: string, status: Part['status']): Part => ({ id, name: id, printerId: '', printHours: 1, quantity: 1, reprints: 0, materials: [], status, fileIds: [] })
const proj = (status: ProjectStatus, parts: Part[]) => ({ ...newProject({ printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }), status, parts })

test.each(['approved', 'queued'] as const)('projeto %s e peça viram Imprimindo', (s) => {
  const out = markPrinting(proj(s, [part('a', 'todo'), part('b', 'todo')]), 'a')
  expect(out.status).toBe('printing')
  expect(out.parts.map((p) => p.status)).toEqual(['printing', 'todo'])
})

test('outros status do projeto ficam; peça já impressa não volta', () => {
  const out = markPrinting(proj('finishing', [part('a', 'printed')]), 'a')
  expect(out.status).toBe('finishing')
  expect(out.parts[0].status).toBe('printed')
})

test('projeto congelado não muda', () => {
  const p = proj('delivered', [part('a', 'todo')])
  expect(markPrinting(p, 'a')).toBe(p)
})

test('sem partId só o projeto muda', () => {
  const out = markPrinting(proj('approved', [part('a', 'todo')]), undefined)
  expect([out.status, out.parts[0].status]).toEqual(['printing', 'todo'])
})

test('printTools: índice original, contagem = maior índice + 1', () => {
  expect(printTools([{ grams: 4, tool: 2 }])).toEqual({ tools: [2], toolCount: 3 })
  expect(printTools([{ grams: 1, tool: 0 }, { grams: 2, tool: 3 }])).toEqual({ tools: [0, 3], toolCount: 4 })
  expect(printTools([{ grams: 1 }, { grams: 2 }])).toEqual({ tools: [0, 1], toolCount: 2 }) // sem `tool`: vale a posição
  expect(printTools([])).toEqual({ tools: [], toolCount: 1 })
})
