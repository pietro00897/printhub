import { expect, test } from 'vitest'
import { newProject } from '../project/record'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { ProjectStatus } from '../domain/types'
import { filterProjects } from './filterProjects'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

function proj(name: string, customer: string, status: ProjectStatus, dueDate: string | null, createdAt: string) {
  return { ...newProject(ctx, createdAt), name, customer, status, dueDate }
}

const a = proj('Vaso', 'Ana', 'printing', '2026-10-20', '2026-10-01T00:00:00.000Z')
const b = proj('Suporte', 'Bruno', 'approved', '2026-10-15', '2026-10-02T00:00:00.000Z')
const c = proj('Caixa', 'Carla', 'delivered', null, '2026-10-03T00:00:00.000Z')
const d = proj('Luminária', 'Dani', 'approved', null, '2026-10-04T00:00:00.000Z')
const all = [a, b, c, d]

test('em aberto exclui entregue e cancelado; ordena por prazo e depois createdAt desc', () => {
  expect(filterProjects(all, '', 'open').map((p) => p.name)).toEqual(['Suporte', 'Vaso', 'Luminária'])
})

test('todos inclui os encerrados', () => {
  expect(filterProjects(all, '', 'all')).toHaveLength(4)
})

test('filtra por um status', () => {
  expect(filterProjects(all, '', 'delivered').map((p) => p.name)).toEqual(['Caixa'])
})

test('busca no nome e no cliente sem diferenciar maiúsculas', () => {
  expect(filterProjects(all, 'VAS', 'all').map((p) => p.name)).toEqual(['Vaso'])
  expect(filterProjects(all, 'bruno', 'all').map((p) => p.name)).toEqual(['Suporte'])
})
