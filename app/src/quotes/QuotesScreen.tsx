import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { repo } from '../db/repo'
import { formatBRL } from '../domain/money'
import { STATUS_LABELS, type QuoteStatus } from '../domain/types'
import { normalizeQuote, quoteTitle } from '../quote/items'
import { setQuoteStatus } from '../quote/quoteService'
import { duplicateQuote } from '../quote/record'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { EmptyState, PageHeader, dialogCls, listCls, noticeCls, rowCls } from '../ui/layout'
import { toneCls, type Tone } from '../ui/tones'
import { deleteQuote } from './cleanup'
import { filterQuotes } from './filterQuotes'

// Cor só quando o status carrega significado.
const STATUS_TONE: Record<QuoteStatus, Tone> = { draft: 'neutral', sent: 'neutral', approved: 'ok', rejected: 'bad' }

/** Quanto tempo o "Desfazer" fica na tela depois de excluir. */
export const UNDO_MS = 8000

/** Confirmação inline de exclusão: o foco vai para "Cancelar". */
function DeleteConfirm({ title, projectName, onConfirm, onCancel }: { title: string; projectName?: string; onConfirm: () => void; onCancel: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancelRef.current?.focus() }, [])
  return (
    <div role="alertdialog" aria-label={`Excluir ${title}`} className={`w-full space-y-2 p-3 ${dialogCls}`}>
      <p className="m-0 text-sm">
        Excluir o orçamento <strong>{title}</strong>? Ele some deste aparelho e dos outros.
        {projectName && <> O projeto <strong>{projectName}</strong> continua, só sem o link para este orçamento.</>}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonCls} onClick={onConfirm}>Excluir orçamento</button>
        <button ref={cancelRef} type="button" className={secondaryButtonCls} onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  )
}

export function QuotesScreen() {
  const quotes = useLiveQuery(() => repo.quotes.list(), []) ?? []
  const projects = useLiveQuery(() => repo.projects.list(), []) ?? []
  const [term, setTerm] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const [undo, setUndo] = useState<{ title: string; run: () => Promise<void> } | null>(null)
  const navigate = useNavigate()

  // O "Desfazer" some sozinho depois de alguns segundos.
  useEffect(() => {
    if (!undo) return
    const t = window.setTimeout(() => setUndo(null), UNDO_MS)
    return () => window.clearTimeout(t)
  }, [undo])

  return (
    <div className="space-y-4">
      <PageHeader title="Orçamentos" />
      <input aria-label="Buscar" placeholder="Buscar por cliente ou descrição" className={inputCls} value={term} onChange={(e) => setTerm(e.target.value)} />
      {undo && (
        <p role="status" className={`${noticeCls} flex items-center gap-3`}>
          <span className="flex-1">Orçamento {undo.title} excluído.</span>
          <button type="button" className="min-h-11 font-semibold underline" onClick={() => { void undo.run(); setUndo(null) }}>Desfazer</button>
        </p>
      )}
      {quotes.length === 0 && <EmptyState>Nenhum orçamento ainda. Faça o primeiro na aba Orçamento.</EmptyState>}
      {quotes.length > 0 && filterQuotes(quotes, term).length === 0 && (
        <EmptyState action={<button type="button" className={secondaryButtonCls} onClick={() => setTerm('')}>Ver todos</button>}>
          Nenhum orçamento encontrado.
        </EmptyState>
      )}
      {quotes.length > 0 && (
        <ul className={listCls}>
          {filterQuotes(quotes, term).map((q) => {
            const title = quoteTitle(normalizeQuote(q)) || 'Sem descrição'
            return (
            <li key={q.id} className={`${rowCls} flex flex-wrap items-center gap-x-3 gap-y-2`}>
              <Link
                to={`/orcamento/${q.id}`}
                className="-mx-2 min-w-0 flex-[1_1_14rem] rounded-lg px-2 py-1 transition-colors duration-150 hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.05]"
              >
                <div className="truncate font-medium">{title}</div>
                <div className="text-sm text-zinc-500">
                  {q.customer || '—'} · {new Date(q.createdAt).toLocaleDateString('pt-BR')} ·{' '}
                  <span className="num">{q.snapshot ? formatBRL(q.snapshot.breakdown.finalPriceCents) : '—'}</span>
                </div>
              </Link>
              <select
                aria-label={`Status de ${title}`}
                className={`min-h-10 shrink-0 cursor-pointer rounded-full border-0 px-3 py-1 text-base font-semibold md:min-h-8 md:text-xs ${toneCls[STATUS_TONE[q.status]]}`}
                value={q.status}
                onChange={(e) => void setQuoteStatus(q.id, e.target.value as QuoteStatus)}
              >
                {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <button
                type="button"
                className={secondaryButtonCls}
                onClick={async () => {
                  const copy = await repo.quotes.save(duplicateQuote(q))
                  navigate(`/orcamento/${copy.id}`)
                }}
              >
                Duplicar
              </button>
              <button
                type="button"
                aria-label={`Excluir ${title}`}
                aria-expanded={confirming === q.id}
                className={secondaryButtonCls}
                onClick={() => setConfirming(confirming === q.id ? null : q.id)}
              >
                Excluir
              </button>
              {confirming === q.id && (
                <DeleteConfirm
                  title={title}
                  projectName={projects.find((p) => p.quoteId === q.id)?.name}
                  onCancel={() => setConfirming(null)}
                  onConfirm={async () => {
                    setConfirming(null)
                    const run = await deleteQuote(q)
                    setUndo({ title, run })
                  }}
                />
              )}
            </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
