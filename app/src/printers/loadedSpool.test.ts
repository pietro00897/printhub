import { expect, test } from 'vitest'
import type { Filament, PrinterLoad, Spool } from '../domain/types'
import type { SlicedFile } from '../sliced/slicedClient'
import type { SpoolView } from '../stock/stock'
import { fillNote, findSlicedMatch, guessFilaments, normalizeFileName, resolveFills } from './loadedSpool'

const fil = (id: string, type: string, colorHex: string, brand = 'Voolt'): Filament =>
  ({ id, type, colorHex, colorName: id, brand, archived: false, deleted: false }) as unknown as Filament
const filaments = [fil('fa', 'PLA', '#ff0000'), fil('fb', 'PETG', '#0000ff'), fil('fc', 'PLA', '#00ff00')]
const view = (id: string, filamentId: string, status: Spool['status'] = 'active'): SpoolView =>
  ({ spool: { id, filamentId, status } as Spool, remainingG: 100, pct: 0.5 })
const load = (printerId: string, tool: number, spoolId: string): PrinterLoad => ({ id: `load:${printerId}:${tool}`, printerId, tool, spoolId, updatedAt: '', deleted: false })
const sliced = (patch: Partial<SlicedFile>): SlicedFile =>
  ({ id: 'x', fileName: 'vaso.gcode', projectName: null, materials: [], createdAt: '2026-01-01T00:00:00Z', ...patch }) as SlicedFile

test('normaliza o nome do arquivo', () => {
  expect(normalizeFileName('.Vaso.GCODE')).toBe('vaso')
  expect(normalizeFileName('Vaso.gcode.3mf')).toBe('vaso')
  expect(normalizeFileName('Vaso.gx')).toBe('vaso')
  expect(normalizeFileName('Vaso.3mf')).toBe('vaso')
})

test('acha o fatiado mais recente por arquivo ou projeto', () => {
  const files = [
    sliced({ id: 'old', fileName: 'Vaso.3mf', createdAt: '2026-01-01T00:00:00Z' }),
    sliced({ id: 'new', fileName: 'outro.gcode', projectName: 'VASO', createdAt: '2026-02-01T00:00:00Z' }),
    sliced({ id: 'no', fileName: 'x.gcode' }),
  ]
  expect(findSlicedMatch(files, 'vaso.gcode')?.id).toBe('new')
  expect(findSlicedMatch(files, 'nada.gcode')).toBeUndefined()
})

test('palpite preenche só com um filamento do mesmo tipo e cor; ambíguo, parecido ou novo fica vazio', () => {
  const f = sliced({ materials: [
    { tool: 0, grams: 10, type: 'PETG', colorHex: '#0000ff' },
    { tool: 1, grams: 10, type: 'PLA', colorHex: '#ff0000' },
    { tool: 2, grams: 10, type: 'ABS', colorHex: '#ffffff' },
    { tool: 3, grams: 10, type: 'PLA', colorHex: '#ff1010' },
  ] })
  const dup = [...filaments, fil('fd', 'PLA', '#ff0000', 'Outra')]
  expect(guessFilaments(f, [0, 1, 2], filaments)).toEqual(['fb', 'fa', ''])
  expect(guessFilaments(f, [1], dup)).toEqual([''])
  expect(guessFilaments(f, [3], [fil('x', 'PLA', '#ff6060')])).toEqual([''])
  expect(guessFilaments(f, [9], filaments)).toEqual([''])
  expect(guessFilaments(undefined, [0], filaments)).toEqual([''])
})

test('carregado ganha da peça e do palpite', () => {
  const out = resolveFills({
    printerId: 'p1', tools: [0], loads: [load('p1', 0, 's1')], views: [view('s1', 'fa')],
    partFilamentIds: ['fb'], guessFilamentIds: ['fc'],
  })
  expect(out[0]).toEqual({ filamentId: 'fa', spoolId: 's1', source: 'loaded' })
})

test('peça do orçamento ganha do palpite', () => {
  const out = resolveFills({ printerId: 'p1', tools: [0, 1], loads: [], views: [], partFilamentIds: ['fb', ''], guessFilamentIds: ['fc', 'fc'] })
  expect(out[0]).toEqual({ filamentId: 'fb', spoolId: null, source: 'part' })
  expect(out[1]).toEqual({ filamentId: 'fc', spoolId: null, source: 'guess' })
})

test('rolo carregado arquivado, inexistente, de outra impressora ou apagado é ignorado', () => {
  const base = { printerId: 'p1', tools: [0], views: [view('s1', 'fa', 'archived')], partFilamentIds: ['fb'], guessFilamentIds: [''] }
  expect(resolveFills({ ...base, loads: [load('p1', 0, 's1')] })[0].source).toBe('part')
  expect(resolveFills({ ...base, loads: [load('p1', 0, 'sumiu')] })[0].source).toBe('part')
  expect(resolveFills({ ...base, views: [view('s1', 'fa')], loads: [load('p2', 0, 's1')] })[0].source).toBe('part')
  expect(resolveFills({ ...base, views: [view('s1', 'fa')], loads: [{ ...load('p1', 0, 's1'), deleted: true }] })[0].source).toBe('part')
})

test('sem nada: manual', () => {
  expect(resolveFills({ printerId: 'p1', tools: [0], loads: [], views: [], partFilamentIds: [], guessFilamentIds: [] })[0]).toEqual({ filamentId: '', spoolId: null, source: null })
})

test('notas de origem', () => {
  expect(fillNote('loaded', 0, false)).toBe('Rolo carregado no Bico')
  expect(fillNote('loaded', 1, true)).toBe('Rolo carregado no Slot 2')
  expect(fillNote('guess', 0, false)).toBe('Palpite pelo arquivo fatiado')
  expect(fillNote('part', 0, false)).toBeNull()
})
