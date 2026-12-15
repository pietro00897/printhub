import { expect, test } from 'vitest'
import type { CostSettings, Filament, PrinterLoad, Spool } from '../domain/types'
import type { SpoolView } from '../stock/stock'
import { buildPickerGroups, cardLoad } from './loadView'

const fil = (id: string, type: string, colorName: string, brand = 'Voolt'): Filament =>
  ({ id, type, colorName, brand, colorHex: '#123456', archived: false, deleted: false }) as unknown as Filament
const filaments = [fil('f1', 'PETG', 'Azul'), fil('f2', 'PLA', 'Preto'), fil('f3', 'ABS', 'Verde', 'Esun')]
const view = (id: string, filamentId: string, locationId: string, remainingG: number, status: Spool['status'] = 'active'): SpoolView =>
  ({ spool: { id, code: id.toUpperCase(), filamentId, locationId, status } as Spool, remainingG, pct: 0.5 })
const load = (printerId: string, tool: number, spoolId: string): PrinterLoad => ({ id: `load:${printerId}:${tool}`, printerId, tool, spoolId, updatedAt: '', deleted: false })
const here = { printerId: 'p1', tool: 0 }
const settings = { lowStockG: 150 } as CostSettings

test('grupos na ordem, só ativos, vazio no fim e ordenado por filamento', () => {
  const views = [
    view('r1', 'f2', 'A', 300), view('r2', 'f1', 'A', 0), view('r3', 'f1', 'A', 90), view('r4', 'f3', 'B', 500),
    view('r5', 'f1', 'B', 200, 'archived'), view('r6', 'f2', 'B', 400), view('r7', 'f3', 'A', 50),
  ]
  const groups = buildPickerGroups({ views, filaments, loads: [load('p2', 0, 'r7')], here, usableLocationId: 'A' })
  expect(groups.map((g) => g.title)).toEqual(['Neste local', 'Outros locais', 'Já carregados'])
  expect(groups[0].items.map((i) => i.view.spool.id)).toEqual(['r3', 'r1', 'r2'])
  expect(groups[0].items.at(-1)?.empty).toBe(true)
  expect(groups[1].items.map((i) => i.view.spool.id)).toEqual(['r4', 'r6'])
  expect(groups[2].items.map((i) => i.view.spool.id)).toEqual(['r7'])
  expect(groups[2].items[0].loadedAt).toEqual({ printerId: 'p2', tool: 0 })
})

test('rolo do slot atual fica no grupo do local, marcado como atual; sem local usável tudo vai a "Outros locais"', () => {
  const views = [view('r1', 'f1', 'A', 300), view('r2', 'f2', 'A', 300)]
  const groups = buildPickerGroups({ views, filaments, loads: [load('p1', 0, 'r1'), load('p1', 1, 'r2')], here, usableLocationId: null })
  expect(groups.map((g) => g.title)).toEqual(['Outros locais', 'Já carregados'])
  expect(groups[0].items[0]).toMatchObject({ current: true })
  expect(groups[1].items[0].view.spool.id).toBe('r2')
})

test('busca por código, tipo, cor e marca', () => {
  const views = [view('r1', 'f1', 'A', 300), view('r2', 'f2', 'A', 300), view('r3', 'f3', 'A', 300)]
  const ids = (query: string) => buildPickerGroups({ views, filaments, loads: [], here, usableLocationId: 'A', query }).flatMap((g) => g.items.map((i) => i.view.spool.id))
  expect(ids('r2')).toEqual(['r2'])
  expect(ids('petg')).toEqual(['r1'])
  expect(ids('PRETO')).toEqual(['r2'])
  expect(ids('esun')).toEqual(['r3'])
  expect(ids('zzz')).toEqual([])
})

test('card: sem marcação = nada; Neptune = rolo; ifs = slots', () => {
  const base = { printerId: 'p1', filaments, settings }
  const views = [view('r1', 'f2', 'A', 320), view('r2', 'f1', 'A', 90), view('r3', 'f1', 'A', 500, 'archived')]
  expect(cardLoad({ ...base, ifs: false, loads: [], views })).toBeNull()
  expect(cardLoad({ ...base, ifs: false, loads: [load('p1', 0, 'r1')], views })).toMatchObject({ kind: 'single', code: 'R1', filamentName: 'PLA Preto', remainingG: 320, alert: false })
  expect(cardLoad({ ...base, ifs: false, loads: [load('p1', 0, 'r3')], views })).toBeNull()
  const ifs = cardLoad({ ...base, ifs: true, loads: [load('p1', 0, 'r1'), load('p1', 2, 'r2'), load('p2', 1, 'r1')], views })
  expect(ifs).toMatchObject({ kind: 'ifs', count: 2, alert: true })
  expect((ifs as { slots: unknown[] }).slots).toEqual(['#123456', null, '#123456', null])
})
