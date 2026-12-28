import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { repo } from '../db/repo'
import { formatHours } from '../domain/duration'
import { formatBRL } from '../domain/money'
import { PART_STATUS_LABELS, type FileRef, type Part, type PartStatus, type Project, type ProjectBreakdown } from '../domain/types'
import type { QuoteContext } from '../quote/form'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { PlusIcon } from '../ui/icons'
import { Chip, EmptyState, SectionTitle, listCls, noticeCls, rowCls } from '../ui/layout'
import { partDeductions, revertPart } from '../stock/stockService'
import { formatG } from '../stock/format'
import { DeductDialog } from './DeductDialog'
import { PartForm } from './PartForm'
import { newPart, partGrams, partWasteCents, partWasteGrams, progress, unitsPrinted, withPartStatus, withUnitsPrinted } from './record'
import { useDraft } from '../draft/useDraft'

export function PartsList(props: {
  projectId: string
  frozen: boolean
  parts: Part[]
  ctx: QuoteContext
  breakdown: ProjectBreakdown | null
  files: FileRef[]
  onAttach: (partId: string, files: File[]) => void
  onChange: (patch: (current: Project) => Project) => void
}) {
  // A peça aberta para edição (e o que foi digitado nela) sobrevive à troca de aba.
  const { value: editing, setValue: setEditing } = useDraft<string | null>(`parts-editing:${props.projectId}`, () => null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [deducting, setDeducting] = useState<string | null>(null)
  const [reverting, setReverting] = useState<{ partId: string; name: string; grams: number } | null>(null)
  const { parts, ctx, onChange } = props
  // Gramas já baixadas do estoque por peça (consumos ligados a esta peça): mostra "Baixado do estoque" e evita baixar duas vezes.
  const deducted = useLiveQuery(async () => {
    const m = new Map<string, number>()
    for (const e of await repo.spoolEvents.list()) {
      if (e.kind === 'consume' && e.projectId === props.projectId && e.partId) m.set(e.partId, (m.get(e.partId) ?? 0) + (e.deltaG ?? 0))
    }
    return m
  }, [props.projectId])
  const setParts = (fn: (parts: Part[]) => Part[]) => onChange((cur) => ({ ...cur, parts: fn(cur.parts) }))
  const changeStatus = async (part: Part, status: PartStatus) => {
    // Status anterior lido do banco (a prop pode estar velha); a leitura começa antes do patch
    const stored = repo.projects.get(props.projectId).then((p) => p?.parts.find((x) => x.id === part.id)?.status)
    setParts((all) => all.map((x) => (x.id === part.id ? withPartStatus(x, status) : x)))
    if (status !== 'printed') setDeducting((cur) => (cur === part.id ? null : cur))
    else setReverting((cur) => (cur?.partId === part.id ? null : cur))
    if (props.frozen) return
    const before = (await stored) ?? part.status
    const done = await partDeductions(props.projectId, part.id)
    if (status === 'printed' && before !== 'printed') {
      // sem consumos prévios: não desconta duas vezes
      if (done.length === 0 && partGrams(part) > 0) setDeducting(part.id)
    } else if (before === 'printed' && status !== 'printed' && done.length > 0) {
      setReverting({ partId: part.id, name: part.name, grams: done.reduce((sum, e) => sum + (e.deltaG ?? 0), 0) })
    }
  }
  const patch = (id: string, p: Partial<Part>) => setParts((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x)))
  // Valor absoluto (não "+1" sobre o banco): dois toques rápidos nunca passam do total sem passar pela baixa do estoque.
  const setUnits = (part: Part, count: number) => {
    if (part.quantity > 0 && count >= part.quantity) void changeStatus(part, 'printed')
    else if (part.status === 'printed') {
      // Saiu de "impressa": passa pelo status (oferece estornar a baixa) e depois grava o contador.
      const next = withUnitsPrinted(part, count)
      void changeStatus(part, next.status)
      patch(part.id, { printedCount: next.printedCount })
    } else setParts((all) => all.map((x) => (x.id === part.id ? withUnitsPrinted(x, count) : x)))
  }
  const total = progress({ parts } as Project)

  return (
    <section aria-label="Peças" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <SectionTitle>Peças</SectionTitle>
          {total.total > 0 && <span className="num text-sm text-zinc-500" data-testid="units-total">{total.printed}/{total.total} impressas</span>}
        </div>
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={() => {
            const part = newPart(ctx, `Peça ${parts.length + 1}`)
            setParts((all) => [...all, part])
            setEditing(part.id)
          }}
        >
          <PlusIcon />
          Adicionar peça
        </button>
      </div>
      {parts.length === 0 && <EmptyState>Nenhuma peça ainda. Use Adicionar peça para começar.</EmptyState>}
      <ul className={parts.length === 0 ? 'hidden' : listCls}>
        {parts.map((part) => {
          if (editing === part.id) {
            return (
              <li key={part.id} className="[&>form]:rounded-none [&>form]:border-0">
                <PartForm
                  part={part}
                  ctx={ctx}
                  projectId={props.projectId}
                  onCancel={() => setEditing(null)}
                  onAttachOutput={async (file) => props.onAttach(part.id, [file])}
                  onSave={(next) => {
                    // Só os campos do formulário: status e anexos podem ter mudado enquanto ele estava aberto.
                    const { name, printerId, printHours, quantity, reprints, materials } = next
                    patch(part.id, { name, printerId, printHours, quantity, reprints, materials })
                    setEditing(null)
                  }}
                />
              </li>
            )
          }
          const cost = props.breakdown?.parts.find((x) => x.partId === part.id)?.costCents
          const printer = ctx.printers.find((p) => p.id === part.printerId)
          return (
            <li key={part.id} className={`${rowCls} space-y-2`}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{part.name}</span>
                <span className="text-sm text-zinc-500">{printer?.name ?? 'Sem impressora'}</span>
                <span className="num text-sm">{formatHours(part.printHours)}</span>
                <span className="num text-sm">{partGrams(part)} g</span>
                <span className="num text-sm">×{part.quantity}{part.reprints > 0 ? ` (+${part.reprints})` : ''}</span>
                {partWasteGrams(part) > 0 && (
                  <span className="num text-sm text-zinc-500">perda {formatG(partWasteGrams(part))} · {formatBRL(partWasteCents(part))}</span>
                )}
                {cost !== undefined && (
                  <span className="ml-auto flex items-baseline gap-1.5">
                    <span className="text-[13px] text-zinc-500">Custo</span>
                    <span className="num text-lg font-semibold">{formatBRL(cost)}</span>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div role="group" aria-label={`Unidades impressas de ${part.name}`} className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Uma impressa a menos em ${part.name}`}
                    className={`${secondaryButtonCls} w-11 px-0`}
                    disabled={unitsPrinted(part) === 0}
                    onClick={() => setUnits(part, unitsPrinted(part) - 1)}
                  >
                    −
                  </button>
                  <UnitsField part={part} onCommit={(n) => setUnits(part, n)} />
                  <button
                    type="button"
                    aria-label={`Mais uma impressa em ${part.name}`}
                    className={`${secondaryButtonCls} px-3`}
                    disabled={part.quantity <= 0 || unitsPrinted(part) >= part.quantity}
                    onClick={() => setUnits(part, unitsPrinted(part) + 1)}
                  >
                    +1
                  </button>
                </div>
                {(deducted?.get(part.id) ?? 0) > 0 && (
                  <span title="O filamento desta peça já saiu do estoque">
                    <Chip tone="ok">Baixado do estoque · {formatG(deducted?.get(part.id) ?? 0)}</Chip>
                  </span>
                )}
                {!props.frozen && part.status === 'printed' && deducted !== undefined && !deducted.has(part.id) && partGrams(part) > 0 && deducting !== part.id && (
                  <button type="button" className={secondaryButtonCls} onClick={() => setDeducting(part.id)}>Descontar do estoque</button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={`Status de ${part.name}`}
                  className={`${inputCls} w-auto`}
                  value={part.status}
                  onChange={(e) => void changeStatus(part, e.target.value as PartStatus)}
                >
                  {Object.entries(PART_STATUS_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
                {part.status === 'failed' && (
                  <button type="button" className={secondaryButtonCls} onClick={() => patch(part.id, { reprints: part.reprints + 1 })}>
                    +1 reimpressão
                  </button>
                )}
                <span className="text-sm text-zinc-500">
                  {props.files.filter((f) => f.partId === part.id).length} anexo(s)
                </span>
                <label className={`${secondaryButtonCls} cursor-pointer`}>
                  Anexar
                  <input
                    type="file"
                    hidden
                    multiple
                    aria-label={`Anexar arquivo a ${part.name}`}
                    accept=".stl,.3mf,.obj,.gcode,.gco,.gx,image/*"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files ?? [])
                      e.target.value = ''
                      if (picked.length) props.onAttach(part.id, picked)
                    }}
                  />
                </label>
                <button type="button" className={secondaryButtonCls} onClick={() => setEditing(part.id)}>Editar</button>
                {confirming === part.id ? (
                  <>
                    <button
                      type="button"
                      className={buttonCls}
                      onClick={() => {
                        setConfirming(null)
                        // arquivos da peça removida ficam no projeto, só sem peça
                        onChange((cur) => ({
                          ...cur,
                          parts: cur.parts.filter((x) => x.id !== part.id),
                          files: cur.files.map((f) => (f.partId === part.id ? { ...f, partId: null } : f)),
                        }))
                      }}
                    >
                      Confirmar
                    </button>
                    <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(null)}>Cancelar</button>
                  </>
                ) : (
                  <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(part.id)}>Remover</button>
                )}
              </div>
              {deducting === part.id && part.status === 'printed' && (
                <DeductDialog projectId={props.projectId} part={part} onClose={() => setDeducting(null)} />
              )}
              {reverting?.partId === part.id && (
                <div role="status" className={`flex flex-wrap items-center gap-2 ${noticeCls}`}>
                  <span>Estornar o desconto do estoque ({formatG(reverting.grams)})?</span>
                  <button
                    type="button"
                    className={buttonCls}
                    onClick={() => { const r = reverting; setReverting(null); void revertPart(props.projectId, r.partId) }}
                  >
                    Estornar
                  </button>
                  <button type="button" className={secondaryButtonCls} onClick={() => setReverting(null)}>Manter</button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** "8/20 impressas": o número é editável e grava ao sair do campo (ou Enter). */
function UnitsField({ part, onCommit }: { part: Part; onCommit: (n: number) => void }) {
  const value = unitsPrinted(part)
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text === null) return
    const n = Number(text.replace(',', '.'))
    setText(null)
    if (text.trim() !== '' && Number.isFinite(n) && Math.round(n) !== value) onCommit(n)
  }
  return (
    <label className="flex items-center gap-1 whitespace-nowrap">
      <input
        aria-label={`Impressas de ${part.name}`}
        inputMode="numeric"
        className={`${inputCls} num w-16 px-2 text-center`}
        value={text ?? String(value)}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
      />
      <span className="num text-sm">/{part.quantity} impressas</span>
    </label>
  )
}
