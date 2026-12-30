import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_SETTINGS } from '../db/seeds'
import type { Project, Quote } from '../domain/types'
import { runQuoteCleanup, staleQuotes } from './cleanup'

const NOW = Date.parse('2026-12-30T12:00:00.000Z')
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString()

const q = (id: string, patch: Partial<Quote> = {}): Quote => ({
  id, customer: '', description: id, channelId: 'c', packagingCents: 0, shippingCents: 0, overrides: {}, status: 'draft',
  publicToken: 't', pdfUrl: null, snapshot: null, createdAt: daysAgo(200), updatedAt: daysAgo(100), deleted: false, ...patch,
} as Quote)
const project = (quoteId: string): Project => ({ id: `p-${quoteId}`, quoteId, deleted: false } as Project)

test('só entram os parados há mais que o prazo, não aprovados e sem projeto nem cliente', () => {
  const quotes = [
    q('velho'),
    q('enviado', { status: 'sent' }),
    q('recusado', { status: 'rejected' }),
    q('aprovado', { status: 'approved' }),
    q('com-cliente', { clientId: 'cl1' }),
    q('com-projeto'),
    q('recente', { updatedAt: daysAgo(10) }),
  ]
  const ids = staleQuotes(quotes, [project('com-projeto')], 90, NOW).map((x) => x.id)
  expect(ids).toEqual(['velho', 'enviado', 'recusado'])
})

test('prazo 0 (Nunca) não apaga nada', () => {
  expect(staleQuotes([q('velho')], [], 0, NOW)).toEqual([])
})

test('projeto excluído não protege mais o orçamento', () => {
  expect(staleQuotes([q('a')], [{ ...project('a'), deleted: true }], 90, NOW).map((x) => x.id)).toEqual(['a'])
})

function memoryStorage() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

beforeEach(async () => {
  await db.delete()
  await db.open()
})

test('desligada por padrão: não apaga nada', async () => {
  await repo.settings.save({ ...SEED_SETTINGS })
  await repo.quotes.save(q('velho'))
  expect(await runQuoteCleanup(db, NOW, memoryStorage())).toBe(0)
  expect(await repo.quotes.get('velho')).toBeDefined()
})

test('ligada: apaga os parados uma vez por dia', async () => {
  await repo.settings.save({ ...SEED_SETTINGS, quoteCleanupDays: 90 })
  // save() marca updatedAt como agora; grava direto para simular um orçamento parado.
  await db.quotes.put({ ...q('velho'), dirty: 0 })
  await db.quotes.put({ ...q('novo', { updatedAt: daysAgo(5) }), dirty: 0 })
  const storage = memoryStorage()
  expect(await runQuoteCleanup(db, NOW, storage)).toBe(1)
  expect(await repo.quotes.get('velho')).toBeUndefined()
  expect(await repo.quotes.get('novo')).toBeDefined()
  // A exclusão vai para a nuvem no próximo sync.
  expect((await db.quotes.get('velho'))?.dirty).toBe(1)
  await db.quotes.put({ ...q('outro'), dirty: 0 })
  expect(await runQuoteCleanup(db, NOW + 3_600_000, storage)).toBe(0)
})
