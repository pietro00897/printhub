import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { repo } from '../db/repo'
import { formatBRL } from '../domain/money'
import { STATUS_LABELS, type QuoteStatus } from '../domain/types'
import { normalizeQuote, quoteTitle } from '../quote/items'
import { setQuoteStatus } from '../quote/quoteService'
import { duplicateQuote } from '../quote/record'
import { inputCls, secondaryButtonCls } from '../ui/fields'
import { EmptyState, PageHeader, listCls, rowCls } from '../ui/layout'
import { toneCls, type Tone } from '../ui/tones'
import { filterQuotes } from './filterQuotes'

// Cor só quando o status carrega significado.
const STATUS_TONE: Record<QuoteStatus, Tone> = { draft: 'neutral', sent: 'neutral', approved: 'ok', rejected: 'bad' }

export function QuotesScreen() {
  const quotes = useLiveQuery(() => repo.quotes.list(), []) ?? []
  const [term, setTerm] = useState('')
  const navigate = useNavigate()

  return (
    <div className="space-y-4">
      <PageHeader title="Orçamentos" />
      <input aria-label="Buscar" placeholder="Buscar por cliente ou descrição" className={inputCls} value={term} onChange={(e) => setTerm(e.target.value)} />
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
            </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
