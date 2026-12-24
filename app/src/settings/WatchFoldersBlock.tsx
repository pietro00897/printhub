import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { saveWatchFolders } from '../agents/agentsClient'
import { friendlyError as sharedFriendlyError } from '../cloud/friendlyError'
import type { Agent, WatchFolder, WatchSource } from '../domain/types'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { ChevronRightIcon } from '../ui/icons'
import { Chip, errorCls, noticeCls } from '../ui/layout'
import { problemCounts, foldersStatus, summaryText, watchesSliced } from './watchFoldersModel'
import {
  MAX_FOLDERS, MAX_PATH_CHARS, MSG, SOURCE_EXTENSIONS, SOURCE_LABEL, defaultFolders, extensionsText, validateFolders,
} from './watchFoldersValidation'

export interface DraftRow extends WatchFolder {
  id: string
}

/** Rascunho de um agente; vive no AgentsSection para sobreviver ao poll e à queda de rede. */
export interface WatchDraft {
  rows: DraftRow[]
  /** Veio de "Restaurar padrão" e não foi mexido: salva null. */
  restored: boolean
  touched: string[]
  submitted: boolean
}

let seq = 0
const toRows = (folders: WatchFolder[]): DraftRow[] => folders.map((f) => ({ ...f, id: `r${++seq}` }))

const SOURCES: WatchSource[] = ['flash-studio', 'orcaslicer', 'folder']
const wrapCls = '[overflow-wrap:anywhere]'
const mutedCls = 'text-[12.5px] text-zinc-500'
const linkBtnCls = 'inline-flex min-h-11 items-center font-semibold text-orange-700 hover:underline disabled:opacity-40 dark:text-orange-300'

function startDraft(agent: Agent): WatchDraft {
  const active = (agent.watchFoldersActive ?? [])
    .filter((f) => f.path !== '')
    .map((f): WatchFolder => ({ path: f.path, source: (SOURCES as string[]).includes(f.source) ? (f.source as WatchSource) : 'folder', recursive: f.recursive }))
  const base = agent.watchFolders ?? (active.length ? active : defaultFolders(agent.platform))
  return { rows: toRows(base), restored: false, touched: [], submitted: false }
}

const MISSING_COLUMN_MSG = 'A nuvem ainda não tem as pastas vigiadas. Tente de novo depois da atualização.'

/** Erro cru do Supabase vira pt-BR quando a migration das pastas ainda não foi aplicada. */
function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  const code = (e as { code?: string } | null)?.code ?? ''
  if (/PGRST204|42703/.test(`${code} ${msg}`) || /column .*does not exist|schema cache/i.test(msg)) return MISSING_COLUMN_MSG
  const shown = sharedFriendlyError(e, { fallback: '' })
  if (!shown) return 'Não foi possível salvar as pastas. Tente de novo.'
  return shown === msg ? `Não foi possível salvar as pastas: ${msg.replace(/\.$/, '')}. Tente de novo.` : shown
}

function pluralPastas(n: number): string {
  return `${n} ${n === 1 ? 'pasta' : 'pastas'}`
}

export function WatchFoldersBlock({ agent, online, now, draft, onDraftChange, onSaved }: {
  agent: Agent
  online: boolean
  now: number
  draft: WatchDraft | null
  onDraftChange: (d: WatchDraft | null) => void
  onSaved: () => void
}) {
  const [userOpen, setUserOpen] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<string | null>(null)

  useEffect(() => {
    const target = focusRef.current
    if (!target) return
    focusRef.current = null
    rootRef.current?.querySelector<HTMLElement>(`[data-focus="${target}"]`)?.focus()
  })

  if (!watchesSliced(agent)) return <p className={`border-t border-zinc-300 pt-3 dark:border-zinc-700 ${mutedCls}`}>Este agente não procura fatiados.</p>

  const status = foldersStatus(agent, online, now)
  const { missing, error } = problemCounts(agent)
  const active = agent.watchFoldersActive ?? []
  const editing = draft !== null
  const autoOpen = missing > 0 || error > 0 || status.state === 'pending' || editing
  const open = userOpen ?? autoOpen

  const errors = draft ? validateFolders(draft.rows, agent.platform) : []
  const invalidCount = errors.filter(Boolean).length
  const showErr = (r: DraftRow, i: number) => (draft && (draft.submitted || draft.touched.includes(r.id)) ? errors[i] : null)

  const change = (rows: DraftRow[], extra: Partial<WatchDraft> = {}) => {
    if (draft) onDraftChange({ ...draft, rows, restored: false, ...extra })
  }
  const patchRow = (id: string, patch: Partial<WatchFolder>) => change((draft?.rows ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)))

  const toggle = (e: MouseEvent) => {
    e.preventDefault()
    setUserOpen(!open)
  }

  const edit = () => {
    const d = startDraft(agent)
    focusRef.current = d.rows[0] ? `path:${d.rows[0].id}` : 'add'
    setUserOpen(true)
    onDraftChange(d)
  }
  const cancel = () => {
    focusRef.current = 'edit'
    setSaveError(null)
    onDraftChange(null)
  }
  const add = () => {
    if (!draft || draft.rows.length >= MAX_FOLDERS) return
    const [row] = toRows([{ path: '', source: 'folder', recursive: false }])
    focusRef.current = `path:${row.id}`
    change([...draft.rows, row], { touched: draft.rows.map((r) => r.id) })
  }
  const remove = (id: string) => {
    if (!draft) return
    const i = draft.rows.findIndex((r) => r.id === id)
    const rows = draft.rows.filter((r) => r.id !== id)
    const next = rows[i] ?? rows[i - 1]
    focusRef.current = next ? `path:${next.id}` : 'add'
    change(rows, { touched: [...new Set([...draft.touched, ...draft.rows.map((r) => r.id)])] })
  }
  const restore = () => {
    if (!draft) return
    onDraftChange({ rows: toRows(defaultFolders(agent.platform)), restored: true, touched: [], submitted: false })
  }
  const save = async () => {
    if (!draft) return
    if (invalidCount > 0) {
      const first = draft.rows[errors.findIndex(Boolean)]
      focusRef.current = `path:${first.id}`
      onDraftChange({ ...draft, submitted: true })
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      await saveWatchFolders(agent.id, draft.restored ? null : draft.rows.map((r) => ({ path: r.path.trim(), source: r.source, recursive: r.recursive })))
      focusRef.current = 'title'
      setUserOpen(true)
      onDraftChange(null)
      onSaved()
    } catch (e) {
      setSaveError(friendlyError(e))
      focusRef.current = 'save'
    } finally {
      setSaving(false)
    }
  }

  const summary = `Pastas dos fatiados, ${status.state === 'noinfo' ? 'sem informação' : summaryText(agent)}`

  return (
    <div ref={rootRef} className="border-t border-zinc-300 pt-3 dark:border-zinc-700" aria-busy={saving}>
      <details open={open}>
        <summary
          aria-label={summary}
          onClick={toggle}
          className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 [&::-webkit-details-marker]:hidden"
        >
          <span className={`inline-flex transition-transform ${open ? 'rotate-90' : ''}`}><ChevronRightIcon size={16} /></span>
          <h3 tabIndex={-1} data-focus="title" className="text-base font-semibold outline-none">Pastas dos fatiados</h3>
          {status.state !== 'noinfo' && <span className={mutedCls}>{active.length === 0 ? 'nenhuma pasta' : pluralPastas(active.length)}</span>}
          {error > 0 && <Chip tone="bad">{error === 1 ? '1 recusada' : `${error} recusadas`}</Chip>}
          {missing > 0 && <Chip tone="warn">{missing === 1 ? '1 não encontrada' : `${missing} não encontradas`}</Chip>}
          {status.state !== 'applied' || error + missing === 0 ? <Chip tone={status.tone}>{status.chip}</Chip> : null}
        </summary>

        <div className="space-y-3 pt-2">
          <div role="status">
            {status.text && <p className={mutedCls}>{status.text}</p>}
          </div>
          {status.notice && <p className={noticeCls}>{status.notice}</p>}

          {!editing ? (
            <>
              {active.length > 0 && (
                <ul aria-label={`Pastas vigiadas por ${agent.name}`} className="divide-y divide-zinc-300 dark:divide-zinc-700">
                  {active.map((f, i) => {
                    const exts = f.extensions.length ? f.extensions : (SOURCE_EXTENSIONS[f.source as WatchSource] ?? [])
                    return (
                      <li key={`${f.path}-${i}`} className="space-y-1 py-3 first:pt-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13px] font-medium text-zinc-500">{SOURCE_LABEL[f.source as WatchSource] ?? f.source}</span>
                          <Chip tone={f.status === 'ok' ? 'ok' : f.status === 'missing' ? 'warn' : 'bad'}>
                            {f.status === 'ok' ? 'Vigiando' : f.status === 'missing' ? 'Não encontrada' : 'Recusada'}
                          </Chip>
                        </div>
                        <p className={wrapCls}>{f.path}</p>
                        {f.resolvedPath && f.resolvedPath !== f.path && <p className={`${mutedCls} ${wrapCls}`}>No notebook: {f.resolvedPath}</p>}
                        <p className={mutedCls}>
                          {exts.length ? `Procura ${extensionsText(exts)} · ` : ''}{f.recursive ? 'com subpastas' : 'sem subpastas'}
                        </p>
                        {f.message && <p className={`text-[12.5px] ${wrapCls} ${f.status === 'error' ? 'text-danger' : 'text-zinc-500'}`}>{f.message}</p>}
                      </li>
                    )
                  })}
                </ul>
              )}
              {active.length === 0 && status.state !== 'noinfo' && <p className={mutedCls}>O agente não está vigiando nenhuma pasta.</p>}
              <button type="button" data-focus="edit" className={secondaryButtonCls} onClick={edit}>Editar pastas</button>
            </>
          ) : (
            <fieldset disabled={saving} className="min-w-0 space-y-3 border-0 p-0">
              <p className={mutedCls}>Digite o caminho como está no notebook. Pode usar %TEMP%, %APPDATA%, %USERPROFILE% ou ~. No celular, / vale como \.</p>
              {draft.rows.length === 0 && !draft.restored && <p className={noticeCls}>Sem pastas, o agente não procura fatiados neste notebook.</p>}
              <ul className="divide-y divide-zinc-300 dark:divide-zinc-700">
                {draft.rows.map((r, i) => {
                  const err = showErr(r, i)
                  const n = i + 1
                  return (
                    <li key={r.id} className="space-y-2 py-3 first:pt-0">
                      <div className="space-y-2 md:grid md:grid-cols-[minmax(0,1fr)_11rem] md:gap-3 md:space-y-0">
                        <div className="space-y-1">
                          <label htmlFor={`${r.id}-path`} className="block text-sm font-medium">Caminho da pasta {n}</label>
                          <input
                            id={`${r.id}-path`}
                            data-focus={`path:${r.id}`}
                            className={inputCls}
                            value={r.path}
                            placeholder="%USERPROFILE%\Downloads"
                            maxLength={MAX_PATH_CHARS}
                            autoCapitalize="off"
                            autoCorrect="off"
                            spellCheck={false}
                            autoComplete="off"
                            aria-invalid={err ? true : undefined}
                            aria-describedby={err ? `${r.id}-err` : undefined}
                            onChange={(e) => patchRow(r.id, { path: e.target.value })}
                            onBlur={(e) => {
                              const to = e.relatedTarget
                              // Ir para um botão do bloco: não mostrar o erro agora (o layout desceria e o clique se perderia).
                              if (to instanceof HTMLElement && to.tagName === 'BUTTON' && rootRef.current?.contains(to)) return
                              if (!draft.touched.includes(r.id)) onDraftChange({ ...draft, touched: [...draft.touched, r.id] })
                            }}
                          />
                          {err && <p id={`${r.id}-err`} className="text-[12.5px] text-danger">{err}</p>}
                        </div>
                        <div className="space-y-1">
                          <label htmlFor={`${r.id}-src`} className="block text-sm font-medium">Tipo</label>
                          <select
                            id={`${r.id}-src`}
                            aria-label={`Tipo da pasta ${n}`}
                            className={inputCls}
                            value={r.source}
                            onChange={(e) => patchRow(r.id, { source: e.target.value as WatchSource })}
                          >
                            {SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}
                          </select>
                        </div>
                      </div>
                      <p className={mutedCls}>Procura {extensionsText(SOURCE_EXTENSIONS[r.source])}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex min-h-11 items-center gap-2 text-sm">
                          <input type="checkbox" className="size-5" checked={r.recursive} onChange={(e) => patchRow(r.id, { recursive: e.target.checked })} />
                          Incluir subpastas
                        </label>
                        <button type="button" className={secondaryButtonCls} aria-label={`Remover pasta ${n}`} onClick={() => remove(r.id)}>Remover</button>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <button type="button" data-focus="add" className={secondaryButtonCls} disabled={draft.rows.length >= MAX_FOLDERS} aria-describedby={draft.rows.length >= MAX_FOLDERS ? 'wf-limit' : undefined} onClick={add}>Adicionar pasta</button>
                <button type="button" className={linkBtnCls} onClick={restore}>Restaurar padrão</button>
              </div>
              {draft.rows.length >= MAX_FOLDERS && <p id="wf-limit" className={mutedCls}>Limite de {MAX_FOLDERS} pastas.</p>}
              {draft.restored && <p className={mutedCls}>Vai usar as pastas padrão do agente. Salve para aplicar.</p>}
              {draft.rows.length > MAX_FOLDERS && <p role="alert" className={errorCls}>{MSG.tooMany}</p>}
              {draft.submitted && invalidCount > 0 && <p role="alert" className={errorCls}>Corrija {pluralPastas(invalidCount)} antes de salvar.</p>}
              {saveError && <p role="alert" className={errorCls}>{saveError}</p>}
              <div className="flex flex-wrap gap-2 border-t border-zinc-300 pt-3 dark:border-zinc-700">
                <button type="button" data-focus="save" className={buttonCls} onClick={() => void save()}>{saving ? 'Salvando…' : 'Salvar pastas'}</button>
                <button type="button" className={secondaryButtonCls} onClick={cancel}>Cancelar</button>
              </div>
            </fieldset>
          )}
        </div>
      </details>
    </div>
  )
}
