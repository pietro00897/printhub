import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { repo } from '../db/repo'
import { formatBRL } from '../domain/money'
import { STATUS_LABELS, type Quote, type QuoteStatus } from '../domain/types'
import { duplicateQuote } from '../quote/record'
import { inputCls, secondaryButtonCls } from '../ui/fields'

export function filterQuotes(quotes: Quote[], term: string): Quote[] {
  const t = term.trim().toLowerCase()
  return quotes
    .filter((q) => !t || q.customer.toLowerCase().includes(t) || q.description.toLowerCase().includes(t))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function QuotesScreen() {
  const quotes = useLiveQuery(() => repo.quotes.list(), []) ?? []
  const [term, setTerm] = useState('')
  const navigate = useNavigate()

  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Orçamentos</h1>
      <input aria-label="Buscar" placeholder="Buscar por cliente ou descrição" className={inputCls} value={term} onChange={(e) => setTerm(e.target.value)} />
      {quotes.length === 0 && <p className="text-zinc-500">Nenhum orçamento ainda.</p>}
      <ul className="space-y-2">
        {filterQuotes(quotes, term).map((q) => (
          <li key={q.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-3 shadow-sm dark:bg-zinc-900">
            <Link to={`/orcamento/${q.id}`} className="min-w-0 flex-1">
              <div className="truncate font-medium">{q.description || 'Sem descrição'}</div>
              <div className="text-sm text-zinc-500">
                {q.customer || '—'} · {new Date(q.createdAt).toLocaleDateString('pt-BR')} · {q.snapshot ? formatBRL(q.snapshot.breakdown.finalPriceCents) : '—'}
              </div>
            </Link>
            <select
              aria-label={`Status de ${q.description || q.id}`}
              className="rounded-lg border border-zinc-300 bg-transparent px-2 py-1 text-sm dark:border-zinc-700"
              value={q.status}
              onChange={(e) => void repo.quotes.save({ ...q, status: e.target.value as QuoteStatus })}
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
        ))}
      </ul>
    </div>
  )
}
