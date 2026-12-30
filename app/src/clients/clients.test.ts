import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { addClients, deliveredSummary, toCollectCents, moveClient, moveClientTo, nextStage, parseNames, setStage, sortClients, updateClient } from './clients'

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
})
const names = async () => sortClients(await repos(db).clients.list()).map((c) => c.name)
const idOf = async (name: string) => (await repos(db).clients.list()).find((c) => c.name === name)!.id

test('parseNames: uma por linha, sem marcadores, vazias nem repetidas', () => {
  expect(parseNames('Ana\n- Bruno\r\n\n2. Carla\nana\n  • Dani  ', ['Bruno'])).toEqual(['Ana', 'Carla', 'Dani'])
})

test('addClients cria em Orçamento, no fim, com dirty', async () => {
  expect(await addClients(['Ana', ' ', 'Bruno'], db)).toBe(2)
  expect(await addClients(['Carla'], db)).toBe(1)
  expect(await names()).toEqual(['Ana', 'Bruno', 'Carla'])
  const all = await repos(db).clients.list()
  expect(all.every((c) => c.stage === 'orcamento' && c.orders.length === 0 && c.notes === '')).toBe(true)
  expect(await db.clients.where('dirty').equals(1).count()).toBe(3)
})

test('setStage muda a etapa; nextStage termina em pago', async () => {
  await addClients(['Ana'], db)
  const id = await idOf('Ana')
  await setStage(id, 'entregue', db)
  expect((await repos(db).clients.get(id))?.stage).toBe('entregue')
  expect(nextStage('orcamento')).toBe('fazer')
  expect(nextStage('pago')).toBeNull()
})

test('moveClient troca com o vizinho e para nas pontas', async () => {
  await addClients(['Ana', 'Bruno', 'Carla'], db)
  const ids = [await idOf('Ana'), await idOf('Bruno'), await idOf('Carla')]
  await moveClient(ids[2], -1, ids, db)
  expect(await names()).toEqual(['Ana', 'Carla', 'Bruno'])
  await moveClient(ids[0], -1, ids, db)
  expect(await names()).toEqual(['Ana', 'Carla', 'Bruno'])
})

test('moveClientTo ignora os ocultos (Pago): a ordem relativa deles não muda', async () => {
  await addClients(['Ana', 'Pagante', 'Bruno', 'Carla'], db)
  const [ana, pagante, bruno, carla] = await Promise.all(['Ana', 'Pagante', 'Bruno', 'Carla'].map(idOf))
  await setStage(pagante, 'pago', db)
  await moveClientTo(carla, ana, [ana, bruno, carla], db)
  expect(await names()).toEqual(['Carla', 'Pagante', 'Ana', 'Bruno'])
})

test('updateClient grava pedidos e observações; resumo soma entregues de total', async () => {
  await addClients(['Ana'], db)
  const id = await idOf('Ana')
  await updateClient(id, { notes: 'prefere preto', orders: [{ id: 'o1', title: 'Chaveiros', total: 100, delivered: 45 }, { id: 'o2', title: 'Placa', total: 10, delivered: 10 }] }, db)
  const c = (await repos(db).clients.get(id))!
  expect(c.notes).toBe('prefere preto')
  expect(deliveredSummary(c)).toBe('55 de 110')
  expect(deliveredSummary({ orders: [] })).toBe('')
})

test('quem volta de Pago reaparece no topo', async () => {
  await addClients(['Ana', 'Bruno', 'Carla'], db)
  const carla = await idOf('Carla')
  await setStage(carla, 'pago', db)
  await setStage(carla, 'fazer', db)
  expect(await names()).toEqual(['Carla', 'Ana', 'Bruno'])
})

test('posições empatadas não travam a ordem', async () => {
  const r = repos(db).clients
  for (const n of ['Ana', 'Bruno']) await r.save({ id: n, name: n, stage: 'fazer', position: 5, orders: [], notes: '', updatedAt: '', deleted: false })
  await moveClient('Bruno', -1, ['Ana', 'Bruno'], db)
  expect(await names()).toEqual(['Bruno', 'Ana'])
})

test('toCollectCents soma os valores dos pedidos; sem valor conta zero', () => {
  expect(toCollectCents({ orders: [{ id: 'a', title: '', total: 1, delivered: 1, valueCents: 12050 }, { id: 'b', title: '', total: 1, delivered: 0 }, { id: 'c', title: '', total: 1, delivered: 0, valueCents: 500 }] })).toBe(12550)
})

test('nome repetido (maiúsculas, acentos, espaços) não vira outro cliente', async () => {
  expect(await addClients(['João  Silva'], db)).toBe(1)
  expect(await addClients(['joao silva', ' JOÃO SILVA ', 'Maria', 'maria'], db)).toBe(1)
  expect(await names()).toEqual(['João Silva', 'Maria'])
  expect(parseNames('Joao Silva\nJoão  silva\nAna', ['JOÃO SILVA'])).toEqual(['Ana'])
})

test('ensureClient não duplica pelo nome e só preenche o WhatsApp de quem ainda não tem', async () => {
  const { ensureClient } = await import('./clients')
  const a = await ensureClient('  Ana   Teste ', '', db)
  expect(a.name).toBe('Ana Teste')
  const again = await ensureClient('ana teste', '(32) 99999-1234', db)
  expect(again.id).toBe(a.id)
  expect(again.phone).toBe('(32) 99999-1234')
  const keep = await ensureClient('ANA TESTE', '(11) 98888-0000', db)
  expect(keep.phone).toBe('(32) 99999-1234')
  expect(await repos(db).clients.list()).toHaveLength(1)
})
