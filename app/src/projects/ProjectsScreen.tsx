import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useSync } from '../app/syncContext'
import { repo } from '../db/repo'
import { FROZEN_PROJECT_STATUSES, PROJECT_STATUS_LABELS, type ProjectStatus } from '../domain/types'
import { progress, newProject } from '../project/record'
import { useQuoteContext } from '../quote/useQuoteContext'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { PlusIcon } from '../ui/icons'
import { Chip, EmptyState, PageHeader, listCls, rowLinkCls } from '../ui/layout'
import type { Tone } from '../ui/tones'
import { filterProjects, type ProjectFilter } from './filterProjects'

const localToday = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Cor só onde há significado: imprimindo (dourado) e pronto (verde).
const STATUS_TONE: Partial<Record<ProjectStatus, Tone>> = { printing: 'gold', ready: 'ok' }

const formatDue = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

export function ProjectsScreen({ today = localToday() }: { today?: string }) {
  const ctx = useQuoteContext()
  const projects = useLiveQuery(() => repo.projects.list(), [])
  const [term, setTerm] = useState('')
  const [status, setStatus] = useState<ProjectFilter>('open')
  const navigate = useNavigate()
  const { requestSync } = useSync()

  if (!ctx || !projects) return <p>Carregando…</p>

  const visible = filterProjects(projects, term, status)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Projetos"
        action={
          <button
            type="button"
            className={buttonCls}
            onClick={async () => {
              const saved = await repo.projects.save(newProject(ctx))
              void requestSync()
              navigate(`/projeto/${saved.id}`)
            }}
          >
            <PlusIcon />
            Novo projeto
          </button>
        }
      />
      <div className="flex gap-2">
        <input aria-label="Buscar" placeholder="Buscar por nome ou cliente" className={inputCls} value={term} onChange={(e) => setTerm(e.target.value)} />
        <select aria-label="Status" className={`${inputCls} w-auto`} value={status} onChange={(e) => setStatus(e.target.value as ProjectFilter)}>
          <option value="open">Em aberto</option>
          <option value="all">Todos</option>
          {Object.entries(PROJECT_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {projects.length === 0 && <EmptyState>Nenhum projeto ainda. Crie um ou promova um orçamento aprovado.</EmptyState>}
      {projects.length > 0 && visible.length === 0 && (
        <EmptyState
          action={
            <button
              type="button"
              className={secondaryButtonCls}
              onClick={() => { setStatus('all'); setTerm('') }}
            >
              Ver todos
            </button>
          }
        >
          {term.trim() ? 'Nenhum projeto encontrado.' : status === 'open' ? 'Nenhum projeto em aberto.' : 'Nenhum projeto com esse status.'}
        </EmptyState>
      )}
      {visible.length > 0 && (
        <ul className={listCls}>
          {visible.map((p) => {
            const { printed, total } = progress(p)
            const overdue = !!p.dueDate && p.dueDate < today && !FROZEN_PROJECT_STATUSES.includes(p.status)
            return (
              <li key={p.id} className="first:rounded-t-xl last:rounded-b-xl">
                <Link to={`/projeto/${p.id}`} className={`${rowLinkCls} px-4 py-3`}>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1 truncate font-medium">{p.name || 'Sem nome'}</div>
                    <Chip tone={STATUS_TONE[p.status] ?? 'neutral'}>{PROJECT_STATUS_LABELS[p.status]}</Chip>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-sm text-zinc-500">
                    <span>{p.customer || '—'}</span>
                    {p.dueDate && (
                      <span data-testid="due" className={`num ${overdue ? 'font-medium text-danger' : ''}`}>{formatDue(p.dueDate)}</span>
                    )}
                    {total > 0 && <span className="num">{printed}/{total} impressas</span>}
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
