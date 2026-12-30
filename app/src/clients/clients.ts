import { useLiveQuery } from 'dexie-react-hooks'
import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repo, repos } from '../db/repo'
import { newId } from '../domain/ids'
import { normalizeText } from '../filaments/match'
import { CLIENT_STAGES, type Client, type ClientOrder, type ClientStage } from '../domain/types'

export const STAGE_LABEL: Record<ClientStage, string> = {
  orcamento: 'Orçamento',
  fazer: 'Fazer',
  pronto: 'Pronto',
  entregue: 'Entregue',
  pago: 'Pago',
}

export const sortClients = (list: Client[]): Client[] =>
  [...list].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'pt-BR'))

/** Etapa seguinte do fluxo (Pago é o fim); null no último. */
export function nextStage(stage: ClientStage): ClientStage | null {
  return CLIENT_STAGES[CLIENT_STAGES.indexOf(stage) + 1] ?? null
}

/** Chave do nome para achar repetidos: sem acento, sem caixa e com espaços normalizados ("  joão  SILVA" = "Joao Silva"). */
export const clientNameKey = (name: string): string => normalizeText(name)

/** Cliente já cadastrado com esse nome (pela chave), ou undefined. */
export const findClientByName = (clients: Client[], name: string): Client | undefined => {
  const key = clientNameKey(name)
  return key ? clients.find((c) => clientNameKey(c.name) === key) : undefined
}

const MAX_SUGGESTIONS = 6

/** Clientes cujo nome contém o que foi digitado (sem acento nem caixa); quem começa com o texto vem antes. */
export function suggestClients(clients: Client[], text: string): Client[] {
  const key = clientNameKey(text)
  if (!key) return []
  const starts: Client[] = []
  const contains: Client[] = []
  for (const c of clients) {
    const k = clientNameKey(c.name)
    if (k === key) continue // já está escrito
    if (k.startsWith(key)) starts.push(c)
    else if (k.includes(key)) contains.push(c)
  }
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS)
}

/** Uma linha por cliente; ignora linhas vazias e marcadores de lista ("-", "•", "1."), e nomes repetidos. */
export function parseNames(text: string, existing: string[] = []): string[] {
  const seen = new Set(existing.map(clientNameKey))
  const out: string[] = []
  for (const raw of text.split(/\r?\n/)) {
    const name = raw.replace(/^\s*(?:[-*•–]|\d+[.)])\s*/, '').trim()
    if (!name || seen.has(clientNameKey(name))) continue
    seen.add(clientNameKey(name))
    out.push(name)
  }
  return out
}

/** Cria clientes no fim da lista (etapa Orçamento). Nome já cadastrado (ou repetido na lista) não entra de novo. Devolve quantos entraram. */
export async function addClients(names: string[], db: PrintHubDB = defaultDb): Promise<number> {
  const r = repos(db).clients
  const all = await r.list()
  const seen = new Set(all.map((c) => clientNameKey(c.name)))
  let position = all.reduce((m, c) => Math.max(m, c.position), -1) + 1
  let n = 0
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ')
    if (!name || seen.has(clientNameKey(name))) continue
    seen.add(clientNameKey(name))
    await r.save({ id: newId(), name, stage: 'orcamento', position: position++, orders: [], notes: '', updatedAt: '', deleted: false })
    n++
  }
  return n
}

/**
 * Cliente com esse nome: o que já existe (mesma regra de nome repetido) ou um novo no fim da lista.
 * Com `phone`, grava o WhatsApp no novo e no existente que ainda não tem um.
 */
export async function ensureClient(name: string, phone = '', db: PrintHubDB = defaultDb): Promise<Client> {
  const r = repos(db).clients
  const all = await r.list()
  const clean = name.trim().replace(/\s+/g, ' ')
  const tel = phone.trim()
  if (!clean) throw new Error('Cliente sem nome.')
  const same = findClientByName(all, clean)
  if (same) {
    if (!tel || same.phone?.trim()) return same
    return (await r.update(same.id, (c) => ({ ...c, phone: tel }))) ?? same
  }
  const position = all.reduce((m, c) => Math.max(m, c.position), -1) + 1
  return r.save({ id: newId(), name: clean, stage: 'orcamento', position, orders: [], notes: '', updatedAt: '', deleted: false, ...(tel && { phone: tel }) })
}

export async function setStage(id: string, stage: ClientStage, db: PrintHubDB = defaultDb, keepPosition = false): Promise<void> {
  const r = repos(db).clients
  const top = (await r.list()).reduce((m, c) => Math.min(m, c.position), 0) - 1
  // Quem volta de Pago (engano ou pedido novo) reaparece no topo da lista; o Desfazer mantém o lugar de antes.
  await r.update(id, (c) => (c.stage === stage ? c : { ...c, stage, position: c.stage === 'pago' && !keepPosition ? top : c.position }))
}

export async function updateClient(id: string, patch: Partial<Pick<Client, 'name' | 'notes' | 'orders' | 'phone'>>, db: PrintHubDB = defaultDb): Promise<void> {
  await repos(db).clients.update(id, (c) => ({ ...c, ...patch }))
}

export async function removeClient(id: string, db: PrintHubDB = defaultDb): Promise<void> {
  await repos(db).clients.remove(id)
}

/** Move o cliente `id` uma casa entre os que estão visíveis (`visibleIds`, na ordem da tela). Regrava só quem mudou de posição. */
export async function moveClient(id: string, dir: -1 | 1, visibleIds: string[], db: PrintHubDB = defaultDb): Promise<void> {
  const from = visibleIds.indexOf(id)
  const to = from + dir
  if (from < 0 || to < 0 || to >= visibleIds.length) return
  await moveClientTo(id, visibleIds[to], visibleIds, db)
}

/** Põe `id` na posição que `targetId` ocupa hoje (usado ao soltar o arraste). */
export async function moveClientTo(id: string, targetId: string, visibleIds: string[], db: PrintHubDB = defaultDb): Promise<void> {
  const order = [...visibleIds]
  const from = order.indexOf(id)
  const to = order.indexOf(targetId)
  if (from < 0 || to < 0 || from === to) return
  order.splice(from, 1)
  order.splice(to, 0, id)
  const r = repos(db).clients
  const rows = new Map((await r.list()).map((c) => [c.id, c]))
  // Reaproveita as posições (ordenadas) dos visíveis, assim os ocultos (Pago) não se mexem.
  // Se houver empate (dois aparelhos offline), renumera a partir da menor: base, base+1, ...
  const sorted = order.map((i) => rows.get(i)?.position ?? 0).sort((a, b) => a - b)
  const tied = sorted.some((p, i) => i > 0 && p === sorted[i - 1])
  const slots = tied ? sorted.map((_, i) => sorted[0] + i) : sorted
  for (let i = 0; i < order.length; i++) {
    const c = rows.get(order[i])
    if (c && c.position !== slots[i]) await r.update(c.id, (cur) => ({ ...cur, position: slots[i] }))
  }
}

export function newOrder(): ClientOrder {
  return { id: newId(), title: '', total: 0, delivered: 0 }
}

/** "45 de 100"; só diz algo quando há total. */
export function deliveredText(o: Pick<ClientOrder, 'total' | 'delivered'>): string {
  return `${o.delivered} de ${o.total}`
}

/** Soma dos valores dos pedidos (centavos): o que falta cobrar de quem está em Entregue. */
export function toCollectCents(c: Pick<Client, 'orders'>): number {
  return c.orders.reduce((s, o) => s + (o.valueCents ?? 0), 0)
}

/** Resumo para a linha: soma dos pedidos, ou '' sem pedidos. */
export function deliveredSummary(c: Pick<Client, 'orders'>): string {
  const total = c.orders.reduce((s, o) => s + o.total, 0)
  if (!total) return ''
  return deliveredText({ total, delivered: c.orders.reduce((s, o) => s + o.delivered, 0) })
}

export function useClients(): Client[] | undefined {
  return useLiveQuery(() => repo.clients.list().then(sortClients), [])
}
