import { clientNameKey } from '../clients/clients'
import { db as defaultDb, type PrintHubDB } from '../db/db'
import { repos } from '../db/repo'
import { nowIso } from '../domain/ids'
import type { Client, ClientOrder, Project, ProjectStatus, Quote } from '../domain/types'
import { newPart, newProject, setProjectStatus } from '../project/record'
import type { QuoteContext } from '../quote/form'

/**
 * Projetos x pedidos do cliente.
 * O pedido (`ClientOrder`) guarda só título, total, entregues e valor; o projeto guarda as peças, impressora, filamento,
 * custo, prazo e status. A ficha do cliente passa a mostrar os projetos e orçamentos daquele cliente (pelo nome, sem
 * acento nem caixa, e pelo `projectId` gravado no pedido convertido). O pedido antigo fica guardado como estava.
 */

const byNewest = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt)

/** Ligado pelo id do cliente; sem id (registros antigos), pelo nome. Ligado a outro cliente nunca entra pelo nome. */
function belongs(rec: { clientId?: string; customer: string }, client: Pick<Client, 'id' | 'name'>, key: string): boolean {
  if (rec.clientId) return rec.clientId === client.id
  return !!key && clientNameKey(rec.customer) === key
}

export function projectsOfClient(projects: Project[], client: Pick<Client, 'id' | 'name' | 'orders'>): Project[] {
  const key = clientNameKey(client.name)
  const linked = new Set(client.orders.map((o) => o.projectId).filter((x): x is string => !!x))
  return projects.filter((p) => !p.deleted && (linked.has(p.id) || belongs(p, client, key))).sort(byNewest)
}

export function quotesOfClient(quotes: Quote[], client: Pick<Client, 'id' | 'name'>): Quote[] {
  const key = clientNameKey(client.name)
  return quotes.filter((q) => !q.deleted && belongs(q, client, key)).sort(byNewest)
}

/** Id fixo por pedido: converter o mesmo pedido em dois aparelhos dá um projeto só (o mais recente vence). */
export const orderProjectId = (orderId: string): string => `pedido:${orderId}`

/** Projeto equivalente ao pedido: uma peça com o total pedido; as entregues já contam como impressas. */
export function projectFromOrder(client: Pick<Client, 'id' | 'name'>, order: ClientOrder, ctx: QuoteContext, now = nowIso()): Project {
  const quantity = Math.max(1, Math.round(order.total))
  const delivered = Math.min(quantity, Math.max(0, Math.round(order.delivered)))
  const title = order.title.trim()
  const part = { ...newPart(ctx, title || 'Peça 1'), quantity, printedCount: delivered }
  const notes = [
    `Criado a partir do pedido ${title ? `"${title}"` : 'sem título'} de ${client.name}.`,
    `No pedido: ${order.delivered} de ${order.total} entregues${order.valueCents ? '' : ', sem valor'}.`,
    'Confira impressora e gramas da peça para o custo sair certo.',
  ].join('\n')
  const status: ProjectStatus = order.total > 0 && delivered >= quantity ? 'ready' : delivered > 0 ? 'printing' : 'approved'
  return {
    ...newProject(ctx, now),
    id: orderProjectId(order.id),
    name: title || `Pedido de ${client.name}`,
    customer: client.name,
    clientId: client.id,
    status,
    finalPriceCents: order.valueCents && order.valueCents > 0 ? order.valueCents : null,
    notes,
    parts: [{ ...part, status: delivered >= quantity ? 'printed' : delivered > 0 ? 'printing' : 'todo' }],
  }
}

/** Tudo entregue vira "Entregue" quando dá para congelar o custo; senão fica "Pronto". */
function finalStatus(p: Project, order: ClientOrder, ctx: QuoteContext): Project {
  if (!(order.total > 0 && order.delivered >= order.total)) return p
  return setProjectStatus(p, 'delivered', ctx) ?? p
}

/**
 * "Transformar em projeto": cria o projeto do pedido e grava o vínculo no pedido. Nunca apaga nem muda o resto do pedido.
 * Já convertido (e o projeto existe), só devolve o projeto. Devolve null se o cliente ou o pedido não existem.
 */
export async function convertOrderToProject(clientId: string, orderId: string, ctx: QuoteContext, db: PrintHubDB = defaultDb): Promise<Project | null> {
  const r = repos(db)
  return db.transaction('rw', db.clients, db.projects, async () => {
    const client = await r.clients.get(clientId)
    const order = client?.orders.find((o) => o.id === orderId)
    if (!client || !order) return null
    const linked = order.projectId ? await r.projects.get(order.projectId) : undefined
    let project = linked ?? (await r.projects.get(orderProjectId(order.id)))
    if (!project) project = await r.projects.save(finalStatus(projectFromOrder(client, order, ctx), order, ctx))
    const id = project.id
    if (order.projectId !== id) {
      await r.clients.update(clientId, (c) => ({ ...c, orders: c.orders.map((o) => (o.id === orderId ? { ...o, projectId: id } : o)) }))
    }
    return project
  })
}

/** Projeto novo já com o nome do cliente. */
export function newProjectForClient(client: Pick<Client, 'id' | 'name'>, ctx: QuoteContext, now = nowIso()): Project {
  return { ...newProject(ctx, now), customer: client.name, clientId: client.id }
}
