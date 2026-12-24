import { expect, test } from 'vitest'
import type { CostSettings, Spool, SpoolEvent } from '../domain/types'
import { SEED_SETTINGS } from '../db/seeds'
import {
  buildSpoolViews, compareCodes, duplicateCodes, isLowStock, lowStockOf, netFromGross, nextSpoolCode,
  spoolRemaining, stockByFilament, suggestAllocations,
} from './stock'

let n = 0
const ev = (p: Partial<SpoolEvent> & Pick<SpoolEvent, 'kind' | 'at'>): SpoolEvent => ({
  id: `e${++n}`, updatedAt: p.at, deleted: false, spoolId: 's1', netG: null, deltaG: null,
  fromLocationId: null, toLocationId: null, projectId: null, partId: null, note: '', ...p,
})
const create = (at: string, netG = 1000) => ev({ kind: 'create', at, netG })
const weigh = (at: string, netG: number) => ev({ kind: 'weigh', at, netG })
const adjust = (at: string, netG: number) => ev({ kind: 'adjust', at, netG })
const consume = (at: string, deltaG: number) => ev({ kind: 'consume', at, deltaG })

const spool = (p: Partial<Spool> = {}): Spool => ({
  id: 's1', updatedAt: '', deleted: false, filamentId: 'f1', locationId: 'l1', code: 'R-001', initialNetG: 1000,
  tareG: 200, status: 'active', tagUid: null, notes: '', createdAt: '', ...p,
})

test('restante é null sem base', () => {
  expect(spoolRemaining([])).toBeNull()
  expect(spoolRemaining([consume('2026-01-01', 10)])).toBeNull()
})

test('base por create, weigh e adjust', () => {
  expect(spoolRemaining([create('2026-01-01')])).toBe(1000)
  expect(spoolRemaining([create('2026-01-01'), weigh('2026-01-02', 800)])).toBe(800)
  expect(spoolRemaining([create('2026-01-01'), weigh('2026-01-02', 800), adjust('2026-01-03', 750)])).toBe(750)
})

test('consumo depois da base é subtraído; antes da pesagem não conta', () => {
  const events = [create('2026-01-01'), consume('2026-01-02', 100), consume('2026-01-03', 50), weigh('2026-01-04', 700), consume('2026-01-05', 30)]
  expect(spoolRemaining(events)).toBe(670)
  expect(spoolRemaining(events.slice(0, 3))).toBe(850)
})

test('eventos deleted são ignorados', () => {
  const del = { ...consume('2026-01-02', 100), deleted: true }
  expect(spoolRemaining([create('2026-01-01'), del])).toBe(1000)
  expect(spoolRemaining([create('2026-01-01'), { ...weigh('2026-01-03', 10), deleted: true }])).toBe(1000)
})

test('ordena por at, independente da ordem de chegada', () => {
  const events = [consume('2026-01-05', 30), weigh('2026-01-04', 700), consume('2026-01-02', 500), create('2026-01-01')]
  expect(spoolRemaining(events)).toBe(670)
})

test('empate em at desempata por updatedAt', () => {
  const a = { ...weigh('2026-01-01T10:00:00.000Z', 500), updatedAt: '2026-01-01T10:00:01.000Z' }
  const b = { ...weigh('2026-01-01T10:00:00.000Z', 400), updatedAt: '2026-01-01T10:00:02.000Z' }
  expect(spoolRemaining([b, a])).toBe(400)
})

test('estorno (delta negativo) devolve gramas', () => {
  expect(spoolRemaining([create('2026-01-01'), consume('2026-01-02', 100), consume('2026-01-03', -40)])).toBe(940)
})

test('netFromGross nunca é negativo', () => {
  expect(netFromGross(1000, 200)).toBe(800)
  expect(netFromGross(100, 200)).toBe(0)
})

test('nextSpoolCode', () => {
  expect(nextSpoolCode([])).toBe('R-001')
  expect(nextSpoolCode(['abc', 'X-9'])).toBe('R-001')
  expect(nextSpoolCode(['R-001', 'R-005'])).toBe('R-006')
  expect(nextSpoolCode(['R-999'])).toBe('R-1000')
})

test('duplicateCodes', () => {
  const d = duplicateCodes([spool({ id: 'a', code: 'R-001' }), spool({ id: 'b', code: 'R-001' }), spool({ id: 'c', code: 'R-002' })])
  expect([...d]).toEqual(['R-001'])
})

test('views: restante negativo vira 0 e pct fica entre 0 e 1', () => {
  const events = [create('2026-01-01'), consume('2026-01-02', 1200)]
  const [v] = buildSpoolViews([spool()], events)
  expect(v.remainingG).toBe(0)
  expect(v.pct).toBe(0)
  const [w] = buildSpoolViews([spool()], [create('2026-01-01'), consume('2026-01-02', 250)])
  expect(w.remainingG).toBe(750)
  expect(w.pct).toBe(0.75)
})

test('views: rolo sem eventos usa o inicial', () => {
  const [v] = buildSpoolViews([spool()], [])
  expect(v.remainingG).toBe(1000)
})

test('views só usam eventos do próprio rolo', () => {
  const events = [create('2026-01-01'), { ...consume('2026-01-02', 500), spoolId: 'other' }]
  expect(buildSpoolViews([spool()], events)[0].remainingG).toBe(1000)
})

test('stockByFilament soma só rolos ativos, mas lista filamentos só com rolos vazios/arquivados com 0', () => {
  const views = buildSpoolViews(
    [spool({ id: 'a' }), spool({ id: 'b', status: 'empty' }), spool({ id: 'c', filamentId: 'f2' }), spool({ id: 'd', status: 'active' })],
    [
      { ...create('2026-01-01'), spoolId: 'a' }, { ...create('2026-01-01'), spoolId: 'b' },
      { ...create('2026-01-01', 500), spoolId: 'c' }, { ...consume('2026-01-02', 100), spoolId: 'a' },
    ],
  )
  const m = stockByFilament(views)
  expect(m.get('f1')).toBe(900 + 1000)
  expect(m.get('f2')).toBe(500)
})

test('stockByFilament: filamento só com rolo vazio ou arquivado aparece com 0; sem rolos não aparece', () => {
  const views = buildSpoolViews(
    [spool({ id: 'a', filamentId: 'f1', status: 'empty' }), spool({ id: 'b', filamentId: 'f2', status: 'archived' })],
    [{ ...create('2026-01-01'), spoolId: 'a' }, { ...create('2026-01-01'), spoolId: 'b' }],
  )
  const m = stockByFilament(views)
  expect(m.get('f1')).toBe(0)
  expect(m.get('f2')).toBe(0)
  expect(m.has('f3')).toBe(false)
})

test('views sem base: inicial menos os consumos', () => {
  const events = [consume('2026-01-02', 100), consume('2026-01-03', 50), { ...consume('2026-01-04', 500), deleted: true }]
  expect(buildSpoolViews([spool()], events)[0].remainingG).toBe(850)
})

const NOW = Date.parse('2026-06-01T12:00:00.000Z')
const future = (kind: 'weigh' | 'consume', netOrDelta: number) => {
  const at = '2026-06-11T12:00:00.000Z' // relógio adiantado em 10 dias
  return kind === 'weigh' ? weigh(at, netOrDelta) : consume(at, netOrDelta)
}

test('pesagem datada no futuro é limitada a agora e perde para pesagem local posterior', () => {
  const bad = { ...future('weigh', 100), updatedAt: '2026-06-01T11:00:00.000Z' }
  const events = [create('2026-05-01T00:00:00.000Z'), bad]
  expect(spoolRemaining(events, NOW)).toBe(100)
  const local = { ...weigh('2026-06-01T12:00:00.000Z', 800), updatedAt: '2026-06-01T12:00:00.000Z' }
  expect(spoolRemaining([...events, local], NOW)).toBe(800)
})

test('pesagem no futuro não esconde o consumo local feito agora', () => {
  const events = [create('2026-05-01T00:00:00.000Z'), future('weigh', 500), consume('2026-06-01T12:00:00.000Z', 30)]
  expect(spoolRemaining(events, NOW)).toBe(470)
})

test('consumo no futuro conta como agora e não vira base de nada', () => {
  const events = [create('2026-05-01T00:00:00.000Z'), future('consume', 40)]
  expect(spoolRemaining(events, NOW)).toBe(960)
})

test('estoque baixo', () => {
  expect(lowStockOf(SEED_SETTINGS)).toBe(150)
  expect(lowStockOf({ ...SEED_SETTINGS, lowStockG: undefined } as unknown as CostSettings)).toBe(150)
  expect(isLowStock(149, SEED_SETTINGS)).toBe(true)
  expect(isLowStock(150, SEED_SETTINGS)).toBe(false)
})

const mk = (id: string, filamentId: string, locationId: string, remaining: number, status: Spool['status'] = 'active') =>
  buildSpoolViews([spool({ id, filamentId, locationId, status, initialNetG: 1000 })], [{ ...create('2026-01-01', remaining), spoolId: id }])[0]

test('suggestAllocations prefere o local do aparelho e o menor restante', () => {
  const views = [mk('a', 'f1', 'l2', 100), mk('b', 'f1', 'l1', 800), mk('c', 'f1', 'l1', 300), mk('d', 'f1', 'l1', 0), mk('e', 'f1', 'l1', 50, 'empty')]
  const r = suggestAllocations([{ filamentId: 'f1', grams: 20 }], 3, views, 'l1')
  expect(r).toEqual([{ filamentId: 'f1', grams: 60, spoolId: 'c', index: 0 }])
})

test('suggestAllocations usa outro local quando não há rolo no do aparelho', () => {
  const views = [mk('a', 'f1', 'l2', 500), mk('b', 'f1', 'l3', 200)]
  expect(suggestAllocations([{ filamentId: 'f1', grams: 10 }], 1, views, 'l1')[0].spoolId).toBe('b')
  expect(suggestAllocations([{ filamentId: 'f1', grams: 10 }], 1, views, null)[0].spoolId).toBe('b')
})

test('suggestAllocations sem rolo e com gramas 0', () => {
  const views = [mk('a', 'f1', 'l1', 500)]
  expect(suggestAllocations([{ filamentId: 'f2', grams: 10 }], 1, views, 'l1')).toEqual([{ filamentId: 'f2', grams: 10, spoolId: null, index: 0 }])
  expect(suggestAllocations([{ filamentId: 'f1', grams: 0 }], 2, views, 'l1')).toEqual([])
})

test('consumo no mesmo milissegundo do cadastro conta', () => {
  const t = '2026-01-01T00:00:00.000Z'
  expect(spoolRemaining([create(t), consume(t, 900)])).toBe(100)
  expect(spoolRemaining([consume(t, 900), create(t)])).toBe(100)
})

test('compareCodes ordena códigos de rolo em ordem natural', () => {
  expect(['R-010', 'R-002', 'r-001', 'R-9'].sort(compareCodes)).toEqual(['r-001', 'R-002', 'R-9', 'R-010'])
})
