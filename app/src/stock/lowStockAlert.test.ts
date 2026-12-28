import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { SEED_SETTINGS } from '../db/seeds'
import type { CostSettings } from '../domain/types'
import { LOW_STOCK_META_KEY, checkLowStock, lowStockIdle, lowStockMessage, queueLowStockCheck } from './lowStockAlert'
import { consumeSpool, createSpools, weighSpool } from './stockService'

let db: PrintHubDB
const filament = { id: 'f1', brand: 'Voolt', type: 'PLA', colorName: 'Branco', colorHex: '#ffffff', pricePaidCents: 10000, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false }

async function setup(settings: Partial<CostSettings> = {}) {
  const r = repos(db)
  await r.settings.save({ ...SEED_SETTINGS, lowStockG: 150, ntfyServer: 'https://ntfy.sh', ntfyTopic: 'printhub-abc', ...settings })
  await r.filaments.save(filament)
  const [s] = await createSpools({ filamentId: 'f1', locationId: 'l1', initialNetG: 1000, tareG: 200 }, undefined, db)
  return s
}

// Nenhum teste sai para a rede: o envio automático (depois de cada consumo) bate num fetch falso que falha.
const offline = vi.fn(async () => { throw new TypeError('Failed to fetch') })
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
  vi.stubGlobal('fetch', offline)
})
afterEach(async () => {
  await lowStockIdle()
  vi.unstubAllGlobals()
})
/** Consumo/pesagem e depois espera o envio automático (que falha, offline) terminar. */
const settle = async <T,>(p: Promise<T>) => { const out = await p; await lowStockIdle(); return out }

test('texto sem dados pessoais', () => {
  expect(lowStockMessage(filament, 120)).toBe('PrintHub: PLA Branco (Voolt) está acabando: 120 g.')
  expect(lowStockMessage(undefined, 80)).toBe('PrintHub: Um filamento está acabando: 80 g.')
})

test('avisa uma vez quando fica abaixo do limite e volta a avisar só depois de sair do estado baixo', async () => {
  const s = await setup()
  const send = vi.fn(async () => {})
  expect(await checkLowStock([s.id], db, send)).toEqual([]) // 1000 g: nada
  await settle(consumeSpool(s.id, 880, { id: 'c1' }, db)) // 120 g
  expect(await checkLowStock([s.id], db, send)).toEqual([s.id])
  expect(send).toHaveBeenCalledWith('https://ntfy.sh/printhub-abc', 'PrintHub: PLA Branco (Voolt) está acabando: 120 g.')
  await settle(consumeSpool(s.id, 20, { id: 'c2' }, db))
  expect(await checkLowStock([s.id], db, send)).toEqual([]) // já avisado
  await settle(weighSpool(s.id, 1200, {}, db)) // pesou de novo: 1000 g, saiu do baixo
  await checkLowStock([s.id], db, send)
  expect(JSON.parse((await db.meta.get(LOW_STOCK_META_KEY))!.value)).toEqual([])
  await settle(consumeSpool(s.id, 900, { id: 'c3' }, db))
  expect(await checkLowStock([s.id], db, send)).toEqual([s.id])
  expect(send).toHaveBeenCalledTimes(2)
})

test('sem tópico, com servidor inválido ou rolo vazio/arquivado não manda nada', async () => {
  const send = vi.fn(async () => {})
  const s = await setup({ ntfyTopic: '' })
  await settle(consumeSpool(s.id, 950, { id: 'c1' }, db))
  expect(await checkLowStock([s.id], db, send)).toEqual([])
  await repos(db).settings.update(SEED_SETTINGS.id, (c) => ({ ...c, ntfyTopic: 'printhub-abc', ntfyServer: 'ntfy.sh sem esquema' }))
  expect(await checkLowStock([s.id], db, send)).toEqual([])
  await repos(db).settings.update(SEED_SETTINGS.id, (c) => ({ ...c, ntfyServer: 'https://ntfy.exemplo.com/' }))
  await repos(db).spools.update(s.id, (x) => ({ ...x, status: 'empty' }))
  expect(await checkLowStock([s.id], db, send)).toEqual([])
  expect(send).not.toHaveBeenCalled()
})

test('falha de rede não marca: tenta de novo na próxima vez; servidor próprio sem barra final', async () => {
  const s = await setup({ ntfyServer: 'https://ntfy.exemplo.com/' })
  await settle(consumeSpool(s.id, 900, { id: 'c1' }, db))
  const failing = vi.fn(async () => { throw new TypeError('Failed to fetch') })
  expect(await checkLowStock([s.id], db, failing)).toEqual([])
  const ok = vi.fn(async () => {})
  expect(await checkLowStock([s.id], db, ok)).toEqual([s.id])
  expect(ok).toHaveBeenCalledWith('https://ntfy.exemplo.com/printhub-abc', expect.any(String))
})

test('consumo pelo app dispara o envio sozinho (POST no servidor configurado)', async () => {
  const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)
  const s = await setup()
  await consumeSpool(s.id, 900, {}, db)
  await lowStockIdle()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  await consumeSpool(s.id, 10, {}, db) // já avisado: não manda de novo
  await lowStockIdle()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock).toHaveBeenCalledWith('https://ntfy.sh/printhub-abc', expect.objectContaining({ method: 'POST', body: 'PrintHub: PLA Branco (Voolt) está acabando: 100 g.' }))
  queueLowStockCheck([]) // lista vazia não faz nada
})
