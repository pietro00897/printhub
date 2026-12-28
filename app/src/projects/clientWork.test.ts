import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Client, ClientOrder, Quote } from '../domain/types'
import { newProject } from '../project/record'
import { TEST_PRINTERS } from '../test/fixtures'
import { convertOrderToProject, newProjectForClient, orderProjectId, projectFromOrder, projectsOfClient, quotesOfClient } from './clientWork'

const ctx = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const order = (o: Partial<ClientOrder> = {}): ClientOrder => ({ id: 'o1', title: 'Chaveiros', total: 100, delivered: 45, valueCents: 25000, ...o })
const client = (c: Partial<Client> = {}): Client => ({ id: 'c1', name: 'João Silva', stage: 'fazer', position: 0, orders: [order()], notes: 'liga antes', updatedAt: '', deleted: false, ...c })

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})

test('projetos e orçamentos do cliente: pelo nome (sem acento/caixa) e pelo vínculo do pedido', () => {
  const p1 = { ...newProject(ctx, '2026-10-01T00:00:00.000Z'), id: 'a', customer: 'joao  silva' }
  const p2 = { ...newProject(ctx, '2026-10-05T00:00:00.000Z'), id: 'b', customer: 'Outro nome' }
  const p3 = { ...newProject(ctx, '2026-10-03T00:00:00.000Z'), id: 'c', customer: 'Maria' }
  const c = client({ orders: [order({ projectId: 'b' })] })
  expect(projectsOfClient([p1, p2, p3], c).map((p) => p.id)).toEqual(['b', 'a'])
  const q = (id: string, customer: string, createdAt: string) => ({ id, customer, createdAt, deleted: false }) as Quote
  expect(quotesOfClient([q('x', 'JOÃO SILVA', '1'), q('y', 'Ana', '2'), q('z', 'João Silva', '3')], c).map((x) => x.id)).toEqual(['z', 'x'])
  expect(quotesOfClient([q('x', '', '1')], client({ name: '' }))).toEqual([])
})

test('com id do cliente, o vínculo vale mais que o nome (cliente renomeado ou homônimo)', () => {
  const mine = { ...newProject(ctx), id: 'm', customer: 'Nome antigo', clientId: 'c1' }
  const other = { ...newProject(ctx), id: 'o', customer: 'João Silva', clientId: 'c2' }
  expect(projectsOfClient([mine, other], client()).map((p) => p.id)).toEqual(['m'])
  const q = { id: 'q', customer: 'Outro', clientId: 'c1', createdAt: '1', deleted: false } as Quote
  expect(quotesOfClient([q], client()).map((x) => x.id)).toEqual(['q'])
})

test('pedido vira projeto com uma peça do total, entregues contadas como impressas, valor e nota', () => {
  const p = projectFromOrder(client(), order(), ctx)
  expect(p).toMatchObject({ id: orderProjectId('o1'), name: 'Chaveiros', customer: 'João Silva', clientId: 'c1', status: 'printing', finalPriceCents: 25000 })
  expect(p.parts).toHaveLength(1)
  expect(p.parts[0]).toMatchObject({ name: 'Chaveiros', quantity: 100, printedCount: 45, status: 'printing' })
  expect(p.notes).toContain('45 de 100 entregues')
  const empty = projectFromOrder(client(), order({ title: '', total: 0, delivered: 0, valueCents: undefined }), ctx)
  expect(empty).toMatchObject({ name: 'Pedido de João Silva', status: 'approved', finalPriceCents: null })
  expect(empty.parts[0]).toMatchObject({ quantity: 1, printedCount: 0, status: 'todo' })
})

test('Transformar em projeto cria, grava o vínculo e não perde nada do pedido nem do cliente', async () => {
  const r = repos(db)
  await r.clients.save(client())
  const p = await convertOrderToProject('c1', 'o1', ctx, db)
  expect(p?.id).toBe(orderProjectId('o1'))
  expect(await r.projects.get(orderProjectId('o1'))).toBeTruthy()
  const after = (await r.clients.get('c1'))!
  expect(after.orders).toEqual([{ ...order(), projectId: orderProjectId('o1') }])
  expect(after.notes).toBe('liga antes')
  // de novo: não duplica
  await convertOrderToProject('c1', 'o1', ctx, db)
  expect(await r.projects.list()).toHaveLength(1)
  expect(await convertOrderToProject('c1', 'nada', ctx, db)).toBeNull()
  expect(await convertOrderToProject('sem', 'o1', ctx, db)).toBeNull()
})

test('pedido todo entregue vira projeto Entregue (congelado) quando dá para calcular', async () => {
  const r = repos(db)
  await r.clients.save(client({ orders: [order({ delivered: 100 })] }))
  const p = await convertOrderToProject('c1', 'o1', ctx, db)
  expect(p?.status).toBe('delivered')
  expect(p?.snapshot).not.toBeNull()
  expect(p?.parts[0]).toMatchObject({ status: 'printed', printedCount: 100 })
})

test('projeto convertido e depois excluído pode ser criado de novo', async () => {
  const r = repos(db)
  await r.clients.save(client())
  await convertOrderToProject('c1', 'o1', ctx, db)
  await r.projects.remove(orderProjectId('o1'))
  const again = await convertOrderToProject('c1', 'o1', ctx, db)
  expect(again?.deleted).toBe(false)
  expect(await r.projects.get(orderProjectId('o1'))).toBeTruthy()
})

test('novo projeto para o cliente já vem com o nome dele', () => {
  expect(newProjectForClient(client(), ctx)).toMatchObject({ customer: 'João Silva', clientId: 'c1' })
})
