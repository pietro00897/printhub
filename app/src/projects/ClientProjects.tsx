import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useSync } from '../app/syncContext'
import { repo } from '../db/repo'
import { formatBRL } from '../domain/money'
import { PROJECT_STATUS_LABELS, STATUS_LABELS } from '../domain/types'
import { progress } from '../project/record'
import { normalizeQuote, quoteTitle } from '../quote/items'
import { useQuoteContext } from '../quote/useQuoteContext'
import { secondaryButtonCls } from '../ui/fields'
import { PlusIcon } from '../ui/icons'
import { Chip, SectionTitle, errorCls, listCls, rowCls, rowLinkCls } from '../ui/layout'
import { convertOrderToProject, newProjectForClient, projectsOfClient, quotesOfClient } from './clientWork'

/**
 * Bloco da ficha do cliente: projetos e orçamentos com o nome dele, e os pedidos antigos (só leitura) com
 * "Transformar em projeto". Lê o cliente do banco a cada mudança, então nunca grava por cima de uma versão velha.
 * `onLeave` roda antes de abrir um projeto ou orçamento (a ficha é um diálogo: fecha antes de navegar).
 */
export function ClientProjects({ clientId, onLeave }: { clientId: string; onLeave?: () => void }) {
  const data = useLiveQuery(async () => {
    const [client, projects, quotes] = await Promise.all([repo.clients.get(clientId), repo.projects.list(), repo.quotes.list()])
    return client ? { client, projects: projectsOfClient(projects, client), quotes: quotesOfClient(quotes, client) } : null
  }, [clientId])
  const ctx = useQuoteContext()
  const navigate = useNavigate()
  const { requestSync } = useSync()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  if (!data || !ctx) return null
  const { client, projects, quotes } = data
  const go = (to: string) => {
    onLeave?.()
    navigate(to)
  }
  const convert = async (orderId: string) => {
    setBusy(orderId)
    setError('')
    try {
      const project = await convertOrderToProject(client.id, orderId, ctx)
      void requestSync()
      if (project) go(`/projeto/${project.id}`)
    } catch {
      setError('Não consegui criar o projeto. Tente de novo.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-label="Projetos e orçamentos" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionTitle>Projetos e orçamentos</SectionTitle>
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={async () => {
            const saved = await repo.projects.save(newProjectForClient(client, ctx))
            void requestSync()
            go(`/projeto/${saved.id}`)
          }}
        >
          <PlusIcon />
          Novo projeto
        </button>
      </div>

      {projects.length === 0 && quotes.length === 0 && (
        <p className="m-0 text-sm text-zinc-500">Nenhum projeto ou orçamento com o nome {client.name}.</p>
      )}

      {projects.length > 0 && (
        <ul aria-label="Projetos deste cliente" className={listCls}>
          {projects.map((p) => {
            const { printed, total } = progress(p)
            return (
              <li key={p.id} className="first:rounded-t-xl last:rounded-b-xl">
                <Link to={`/projeto/${p.id}`} onClick={() => onLeave?.()} className={`${rowLinkCls} flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3`}>
                  <span className="min-w-0 flex-1 truncate font-medium">{p.name || 'Sem nome'}</span>
                  <Chip>{PROJECT_STATUS_LABELS[p.status]}</Chip>
                  {total > 0 && <span className="num text-sm text-zinc-500">{printed}/{total} impressas</span>}
                </Link>
              </li>
            )
          })}
        </ul>
      )}

      {quotes.length > 0 && (
        <ul aria-label="Orçamentos deste cliente" className={listCls}>
          {quotes.map((q) => (
            <li key={q.id} className="first:rounded-t-xl last:rounded-b-xl">
              <Link to={`/orcamento/${q.id}`} onClick={() => onLeave?.()} className={`${rowLinkCls} flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3`}>
                <span className="min-w-0 flex-1 truncate">Orçamento · {quoteTitle(normalizeQuote(q)) || 'sem descrição'}</span>
                <Chip>{STATUS_LABELS[q.status]}</Chip>
                {q.snapshot && <span className="num text-sm">{formatBRL(q.snapshot.breakdown.finalPriceCents)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {client.orders.length > 0 && (
        <div className="space-y-2 pt-1">
          <h3 className="m-0 text-sm font-semibold">Pedidos antigos</h3>
          <p className="m-0 text-[12.5px] text-zinc-500">Ficam guardados como estavam. Para acompanhar peça por peça, transforme em projeto.</p>
          <ul aria-label="Pedidos antigos" className={listCls}>
            {client.orders.map((o) => (
              <li key={o.id} className={`${rowCls} flex flex-wrap items-center gap-x-3 gap-y-2`}>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.title.trim() || 'Pedido sem título'}</span>
                <span className="num text-sm text-zinc-500">{o.delivered} de {o.total} entregues</span>
                {!!o.valueCents && <span className="num text-sm">{formatBRL(o.valueCents)}</span>}
                {o.projectId && projects.some((p) => p.id === o.projectId) ? (
                  <Link to={`/projeto/${o.projectId}`} onClick={() => onLeave?.()} className={secondaryButtonCls}>Abrir projeto</Link>
                ) : (
                  <button type="button" className={secondaryButtonCls} disabled={busy !== null} onClick={() => void convert(o.id)}>
                    Transformar em projeto
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && <p role="alert" className={errorCls}>{error}</p>}
    </section>
  )
}
