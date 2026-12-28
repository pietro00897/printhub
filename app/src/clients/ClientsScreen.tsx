import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { formatBRL } from '../domain/money'
import { CLIENT_STAGES, type Client, type ClientStage } from '../domain/types'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon } from '../ui/icons'
import { EmptyState, PageHeader, errorCls, listCls, noticeCls } from '../ui/layout'
import { ClientDialog } from './ClientDialog'
import { PasteDialog } from './PasteDialog'
import { STAGE_LABEL, addClients, deliveredSummary, findClientByName, moveClient, moveClientTo, setStage, toCollectCents, useClients } from './clients'

const STAGE_CLS: Record<ClientStage, string> = {
  orcamento: 'border border-zinc-500 bg-transparent text-zinc-700 dark:border-zinc-500 dark:text-zinc-300',
  fazer: 'border border-transparent bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
  pronto: 'border border-transparent bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300',
  entregue: 'border border-transparent bg-orange-300 text-zinc-950', // cheia: salta à vista na rolagem (quem falta cobrar)
  pago: 'border border-transparent bg-zinc-200 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200',
}

function StageSelect({ client, onChange }: { client: Client; onChange: (s: ClientStage) => void }) {
  return (
    <select
      aria-label={`Etapa de ${client.name}`}
      value={client.stage}
      onChange={(e) => onChange(e.target.value as ClientStage)}
      className={`min-h-11 max-w-full rounded-full px-3 py-0.5 text-xs font-semibold md:min-h-9 ${STAGE_CLS[client.stage]}`}
    >
      {CLIENT_STAGES.map((s) => (
        <option key={s} value={s}>{s === 'pago' ? `✓ ${STAGE_LABEL[s]}` : STAGE_LABEL[s]}</option>
      ))}
    </select>
  )
}

const arrowBtn = `${secondaryButtonCls} size-11 shrink-0 px-0 md:size-9 md:min-h-9`

function ClientRow({
  client, index, count, ordering, dragging, dropTarget, onOpen, onStage, onMove, onDragStart, onDragOver, onDragEnd,
}: {
  client: Client
  index: number
  count: number
  ordering: boolean
  dragging: boolean
  dropTarget: boolean
  onOpen: () => void
  onStage: (s: ClientStage) => void
  onMove: (dir: -1 | 1) => void
  onDragStart: () => void
  onDragOver: (overId: string | null) => void
  onDragEnd: (commit: boolean) => void
}) {
  const summary = deliveredSummary(client)
  const collect = client.stage === 'entregue' ? toCollectCents(client) : 0
  const handleMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!dragging) return
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-client-id]')
    onDragOver(el?.dataset.clientId ?? null)
  }
  return (
    <li
      data-client-id={client.id}
      className={`flex items-center gap-1 py-1 pr-2 pl-1 first:rounded-t-xl last:rounded-b-xl ${dragging ? 'bg-orange-300/20' : ''} ${dropTarget ? 'shadow-[inset_0_3px_0_0_var(--color-orange-300)]' : ''}`}
    >
      <button
        type="button"
        aria-label={`Arrastar ${client.name}. Setas para cima e para baixo movem.`}
        title="Arrastar"
        className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-xl text-zinc-500 select-none hover:bg-zinc-900/5 active:cursor-grabbing dark:hover:bg-white/5"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          onDragStart()
        }}
        onPointerMove={handleMove}
        onPointerUp={() => onDragEnd(true)}
        onPointerCancel={() => onDragEnd(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            onMove(e.key === 'ArrowUp' ? -1 : 1)
          }
        }}
      >
        <span aria-hidden="true">⠿</span>
      </button>
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} className="block min-h-11 w-full min-w-0 truncate text-left text-base font-semibold" title={client.name}>
          {client.name}
        </button>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={ordering ? 'max-md:hidden' : ''}><StageSelect client={client} onChange={onStage} /></span>
          {summary && <span className="text-[13px] text-zinc-500 tabular-nums">{summary}</span>}
          {collect > 0 && <span className="text-[13px] font-semibold tabular-nums">A cobrar {formatBRL(collect)}</span>}
        </div>
      </div>
      <div className={`${ordering ? 'flex' : 'hidden md:flex'} shrink-0 gap-1`}>
        <button type="button" className={arrowBtn} aria-label={`Subir ${client.name}`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUpIcon size={16} /></button>
        <button type="button" className={arrowBtn} aria-label={`Descer ${client.name}`} disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDownIcon size={16} /></button>
      </div>
      <span aria-hidden="true" className={`${ordering ? 'max-md:hidden' : ''} flex size-9 shrink-0 items-center justify-center text-zinc-500`}>
        <ChevronRightIcon />
      </span>
    </li>
  )
}

export function ClientsScreen() {
  const clients = useClients()
  const [openId, setOpenId] = useState<string | null>(null)
  const [pasting, setPasting] = useState(false)
  const [ordering, setOrdering] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ text: string; undo?: () => void; undoLabel?: string } | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(noticeTimer.current), [])

  const { active, paid } = useMemo(() => {
    const all = clients ?? []
    return {
      active: all.filter((c) => c.stage !== 'pago'),
      paid: all.filter((c) => c.stage === 'pago').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    }
  }, [clients])
  const ids = useMemo(() => active.map((c) => c.id), [active])
  const toCollect = active.filter((c) => c.stage === 'entregue').length
  const open = clients?.find((c) => c.id === openId)

  function say(text: string, undo?: () => void, undoLabel?: string) {
    clearTimeout(noticeTimer.current)
    setNotice({ text, undo, undoLabel })
    noticeTimer.current = setTimeout(() => setNotice(null), 6000)
  }
  async function guard(fn: () => Promise<void>) {
    setError('')
    try {
      await fn()
    } catch {
      setError('Não consegui salvar. Tente de novo.')
    }
  }
  function changeStage(c: Client, stage: ClientStage) {
    const before = c.stage
    void guard(async () => {
      await setStage(c.id, stage)
      if (stage === 'pago') say(`${c.name} foi para Pagos.`, () => void guard(() => setStage(c.id, before, undefined, true)))
      else if (before === 'pago') say(`${c.name} voltou para a lista.`)
    })
  }
  function endDrag(commit: boolean) {
    const from = dragId
    const to = overId
    setDragId(null)
    setOverId(null)
    if (commit && from && to && from !== to) void guard(() => moveClientTo(from, to, ids))
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Clientes"
        action={
          <div className="flex gap-2">
            <button type="button" className={secondaryButtonCls} onClick={() => setPasting(true)}>Colar lista</button>
            <button type="button" aria-pressed={ordering} className={`${secondaryButtonCls} md:hidden ${ordering ? 'border-orange-600 dark:border-orange-300' : ''}`} onClick={() => setOrdering((v) => !v)}>
              {ordering ? 'Pronto' : 'Ordenar'}
            </button>
          </div>
        }
      />
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const n = name.trim()
          if (!n) return
          // Nome que já existe (sem olhar maiúsculas, acentos e espaços): não cria outro; oferece abrir o que já está lá.
          const same = findClientByName(clients ?? [], n)
          if (same) {
            setName('')
            say(`${same.name} já está na lista${same.stage === 'pago' ? ', em Pagos' : ''}. Não criei outro.`, () => setOpenId(same.id), `Abrir ${same.name}`)
            return
          }
          void guard(async () => {
            // Entra no fim da lista, como a colagem; quem usa o app decide a prioridade.
            await addClients([n])
            setName('')
          })
        }}
      >
        <input aria-label="Nome do novo cliente" className={inputCls} placeholder="Novo cliente" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className={buttonCls} disabled={!name.trim()}>Adicionar</button>
      </form>
      {error && <p role="alert" className={errorCls}>{error}</p>}
      {notice && (
        <p role="status" className={`${noticeCls} flex items-center gap-3`}>
          <span className="flex-1">{notice.text}</span>
          {notice.undo && <button type="button" className="min-h-11 font-semibold underline" onClick={() => { notice.undo?.(); setNotice(null) }}>{notice.undoLabel ?? 'Desfazer'}</button>}
        </p>
      )}

      {clients === undefined ? (
        <p className="text-zinc-500">Carregando…</p>
      ) : clients.length === 0 ? (
        <EmptyState action={<button type="button" className={secondaryButtonCls} onClick={() => setPasting(true)}>Colar lista</button>}>
          Nenhum cliente ainda. Adicione um ou cole a sua lista (um por linha).
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-zinc-500">
            {active.length} na lista{toCollect > 0 && ` · ${toCollect} a cobrar`}
          </p>
          {active.length === 0 ? (
            <EmptyState>Ninguém pendente. Os pagos estão em Pagos.</EmptyState>
          ) : (
            <ol aria-label="Clientes por prioridade" className={`${listCls} m-0 list-none p-0`}>
              {active.map((c, i) => (
                <ClientRow
                  key={c.id}
                  client={c}
                  index={i}
                  count={active.length}
                  ordering={ordering}
                  dragging={dragId === c.id}
                  dropTarget={dragId !== null && overId === c.id && dragId !== c.id}
                  onOpen={() => setOpenId(c.id)}
                  onStage={(s) => changeStage(c, s)}
                  onMove={(dir) => void guard(() => moveClient(c.id, dir, ids))}
                  onDragStart={() => setDragId(c.id)}
                  onDragOver={setOverId}
                  onDragEnd={endDrag}
                />
              ))}
            </ol>
          )}
          {paid.length > 0 && (
            <details className="group">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold">Pagos ({paid.length})</summary>
              <ul className={`${listCls} m-0 list-none p-0`}>
                {paid.map((c) => (
                  <li key={c.id} className="flex items-center gap-2 py-1 pr-2 pl-3 first:rounded-t-xl last:rounded-b-xl">
                    <button type="button" onClick={() => setOpenId(c.id)} className="min-h-11 min-w-0 flex-1 truncate text-left" title={c.name}>{c.name}</button>
                    <StageSelect client={c} onChange={(s) => changeStage(c, s)} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {open && (
        <ClientDialog
          key={open.id}
          client={open}
          onClose={() => setOpenId(null)}
          onTop={() => void guard(async () => {
            const first = active[0]
            if (first && first.id !== open.id && ids.includes(open.id)) await moveClientTo(open.id, first.id, ids)
          })}
        />
      )}
      {pasting && <PasteDialog existing={(clients ?? []).map((c) => c.name)} onClose={() => setPasting(false)} />}
    </div>
  )
}
