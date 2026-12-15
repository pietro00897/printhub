import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAgents } from '../agents/useAgents'
import { repo } from '../db/repo'
import { pricePerKgCents } from '../domain/money'
import type { Part, PrintHistory } from '../domain/types'
import { DeductDialog } from '../project/DeductDialog'
import { partGrams } from '../project/record'
import { filamentLabel } from '../quote/form'
import { formatG } from '../stock/format'
import { suggestAllocations, usableLocationId } from '../stock/stock'
import { consumeSpool, partDeductions, recordPartWaste } from '../stock/stockService'
import { useStock } from '../stock/useStock'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { Chip } from '../ui/layout'
import { fillNote, findSlicedMatch, guessFilaments, resolveFills, type FillSource } from './loadedSpool'
import { useLoads } from './loads'
import { listSlicedFiles, type SlicedFile } from '../sliced/slicedClient'
import { chipLabel, consumeNote, estimateNote, isPartial, noticeText, prefillFilaments, subtitleText } from './deductionText'
import { markDeducted, printerCapabilities } from './printersClient'
import { notifyPendingChanged, usePendingDeductions } from './usePendingDeductions'

const parseGrams = (text: string): number => {
  const n = Number(text.trim().replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

interface Row {
  tool: number
  gramsText: string
  filamentId: string
  /** gramas estimadas originais (só cancelada/interrompida); null = sem estimativa */
  estimateG: number | null
  /** undefined = vale a sugestão; null = "Não descontar" */
  spoolId?: string | null
  /** de onde veio o filamento preenchido (nunca só por cor: vira nota de texto) */
  source?: FillSource | null
  /** o usuário mexeu: o preenchimento automático não sobrescreve mais */
  touched?: boolean
}

interface RowErrors {
  filament?: boolean
  grams?: boolean
}

const mutedCls = 'mt-1 text-[12.5px] text-zinc-500'
const errorCls = 'mt-1 text-[12.5px] text-danger'

/** Baixa sem DeductDialog: o usuário diz o filamento de cada ferramenta; as gramas vêm do histórico (ou à mão). */
function HistoryDeductForm({
  entry, partName, partFilamentIds, locationId, ifs, onDone, onBack,
}: {
  entry: PrintHistory
  partName: string | null
  partFilamentIds: string[]
  locationId: string | null
  ifs: boolean
  onDone: () => void
  onBack: () => void
}) {
  const stock = useStock()
  const partial = isPartial(entry)
  const [rows, setRows] = useState<Row[]>(() => {
    const base: Row[] =
      entry.grams && entry.grams.length > 0
        ? entry.grams.map((g) => ({ tool: g.tool, gramsText: String(Math.round(g.grams * 10) / 10), filamentId: '', estimateG: g.grams }))
        : [{ tool: 0, gramsText: '', filamentId: '', estimateG: null }]
    const prefill = partial && partName ? prefillFilaments(partFilamentIds, base.length) : []
    return base.map((r, i) => ({ ...r, filamentId: prefill[i] ?? '', source: prefill[i] ? ('part' as const) : null }))
  })
  const loads = useLoads()
  const [guessFiles, setGuessFiles] = useState<SlicedFile[] | null>(null)
  const guessAsked = useRef(false)
  const mounted = useRef(true)
  const partIds = useRef(partFilamentIds)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errs, setErrs] = useState<RowErrors[]>([])
  const usableLocation = stock ? usableLocationId(stock.locations, locationId) : null
  const filamentRefs = useRef<(HTMLSelectElement | null)[]>([])
  const gramsRefs = useRef<(HTMLInputElement | null)[]>([])
  const focused = useRef(false)
  const baseId = `ded-${entry.id}`
  const subtitle = subtitleText(entry, partName)

  const suggested = useMemo(
    () =>
      rows.map((r) =>
        stock && r.filamentId
          ? (suggestAllocations([{ filamentId: r.filamentId, grams: Math.max(parseGrams(r.gramsText), 1) }], 1, stock.views, usableLocation)[0]?.spoolId ?? null)
          : null,
      ),
    [rows, stock, usableLocation],
  )

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  // Preenchimento por ferramenta: rolo carregado > peça do orçamento > palpite do fatiado. Só mexe no que o usuário não tocou.
  useEffect(() => {
    if (!stock || !loads) return
    setRows((prev) => {
      const tools = prev.map((r) => r.tool)
      const part = partial && partName ? prefillFilaments(partIds.current, prev.length) : prev.map(() => '')
      const guess = guessFilaments(findSlicedMatch(guessFiles ?? [], entry.fileName), tools, stock.filaments)
      const fills = resolveFills({ printerId: entry.printerId, tools, loads, views: stock.views, partFilamentIds: part, guessFilamentIds: guess })
      let changed = false
      const next = prev.map((r, i) => {
        if (r.touched) return r
        const f = fills[i]
        const spoolId = f.source === 'loaded' ? f.spoolId : undefined
        if (r.filamentId === f.filamentId && (r.source ?? null) === f.source && r.spoolId === spoolId) return r
        changed = true
        return { ...r, filamentId: f.filamentId, source: f.source, spoolId }
      })
      return changed ? next : prev
    })
  }, [stock, loads, guessFiles, partial, partName, entry.fileName, entry.printerId])

  // Palpite pelo fatiado da nuvem: busca única, só quando o formulário abre e ainda falta filamento. Falha = ignora.
  useEffect(() => {
    if (!stock || !loads || guessAsked.current || rows.every((r) => r.filamentId)) return
    guessAsked.current = true
    Promise.resolve()
      .then(() => listSlicedFiles())
      .then((files) => { if (mounted.current) setGuessFiles(files) })
      .catch(() => {})
  }, [stock, loads, rows])

  // ao abrir: primeiro campo vazio (ou Gramas, se tudo veio preenchido)
  useEffect(() => {
    if (!stock || !loads || focused.current) return
    focused.current = true
    const empty = rows.findIndex((r) => !r.filamentId)
    if (empty >= 0) filamentRefs.current[empty]?.focus()
    else gramsRefs.current[0]?.focus()
  }, [stock, loads, rows])

  if (!stock) return <p role="status" className="text-sm text-zinc-500">Carregando estoque…</p>

  const chosen = (i: number) => (rows[i].spoolId !== undefined ? rows[i].spoolId : suggested[i])
  const patchRow = (i: number, p: Partial<Row>) => {
    setRows(
      rows.map((r, j) => {
        if (j !== i) return r
        const touch: Partial<Row> = {}
        if (p.filamentId !== undefined) Object.assign(touch, { source: null, touched: true })
        else if (p.spoolId !== undefined) Object.assign(touch, { touched: true, ...(r.source === 'loaded' ? { source: null } : {}) })
        return { ...r, ...p, ...touch }
      }),
    )
    setErrs((e) => e.map((x, j) => (j === i ? { ...x, ...(p.filamentId !== undefined ? { filament: false } : {}), ...(p.gramsText !== undefined ? { grams: false } : {}) } : x)))
  }
  const locationName = (id: string) => stock.locations.find((l) => l.id === id)?.name ?? ''

  async function submit() {
    const found: RowErrors[] = rows.map((r) => ({ filament: !r.filamentId, grams: !(parseGrams(r.gramsText) > 0) }))
    if (found.some((x) => x.filament || x.grams)) {
      setErrs(found)
      const first = found.findIndex((x) => x.filament || x.grams)
      ;(found[first].filament ? filamentRefs.current[first] : gramsRefs.current[first])?.focus()
      return
    }
    setErrs([])
    setBusy(true)
    setError(null)
    try {
      for (const [i, r] of rows.entries()) {
        const spoolId = chosen(i)
        const grams = parseGrams(r.gramsText)
        if (!spoolId || !(grams > 0)) continue
        // id determinístico: repetir a baixa da mesma impressão não duplica
        await consumeSpool(spoolId, grams, { id: `consume:history:${entry.id}:${r.tool}`, note: consumeNote(entry, partName) })
      }
      // FT10: perda da cancelada/interrompida entra no custo da peça (independe de qual rolo foi descontado)
      if (partial && partName && entry.projectId && entry.partId) {
        const grams = rows.reduce((sum, r) => sum + parseGrams(r.gramsText), 0)
        const filaments = stock?.filaments ?? []
        const cents = rows.reduce((sum, r) => {
          const f = filaments.find((x) => x.id === r.filamentId)
          return sum + (f ? Math.round((parseGrams(r.gramsText) / 1000) * pricePerKgCents(f.pricePaidCents, f.spoolWeightG)) : 0)
        }, 0)
        await recordPartWaste(entry.projectId, entry.partId, { historyId: entry.id, grams, cents })
      }
      await markDeducted(entry.id)
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <form
      aria-label="Descontar do estoque"
      aria-busy={busy}
      aria-describedby={subtitle ? `${baseId}-sub` : undefined}
      className="max-w-3xl space-y-3 rounded-xl border border-orange-600 bg-white p-4 dark:border-orange-300 dark:bg-zinc-900"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) void submit()
      }}
    >
      <h3 className="font-[650] [overflow-wrap:anywhere]">Descontar do estoque: {entry.fileName}</h3>
      {subtitle && <p id={`${baseId}-sub`} className="text-sm text-zinc-500">{subtitle}</p>}
      {rows.map((r, i) => {
        const options = r.filamentId ? stock.views.filter((v) => v.spool.status === 'active' && v.spool.filamentId === r.filamentId) : []
        const n = rows.length > 1 ? ` ${i + 1}` : ''
        const e = errs[i] ?? {}
        const noteId = `${baseId}-note-${i}`
        const gramsErrId = `${baseId}-gerr-${i}`
        const filErrId = `${baseId}-ferr-${i}`
        const note = fillNote(r.source ?? null, r.tool, ifs)
        const describedBy = [partial ? noteId : '', e.grams ? gramsErrId : ''].filter(Boolean).join(' ') || undefined
        return (
          <fieldset key={i} className="min-w-0 space-y-2 md:grid md:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)] md:gap-3 md:space-y-0">
            {rows.length > 1 && <legend className="mb-1 text-sm font-semibold">Ferramenta {i + 1}</legend>}
            <label className="block min-w-0 space-y-1">
              <span className="text-sm text-zinc-500">Filamento{n}</span>
              <select
                ref={(el) => { filamentRefs.current[i] = el }}
                className={inputCls}
                aria-label={`Filamento${n}`}
                aria-invalid={e.filament || undefined}
                aria-describedby={[e.filament ? filErrId : '', note ? `${baseId}-src-${i}` : ''].filter(Boolean).join(' ') || undefined}
                value={r.filamentId}
                onChange={(ev) => patchRow(i, { filamentId: ev.target.value, spoolId: undefined })}
              >
                <option value="">Escolher…</option>
                {stock.filaments.map((f) => <option key={f.id} value={f.id}>{filamentLabel(f)}</option>)}
              </select>
              {note && <p id={`${baseId}-src-${i}`} className={mutedCls}>{note}</p>}
              {e.filament && <p id={filErrId} className={errorCls}>Escolha o filamento.</p>}
            </label>
            <label className="block min-w-0 space-y-1">
              <span className="text-sm text-zinc-500">Gramas{n}</span>
              <input
                ref={(el) => { gramsRefs.current[i] = el }}
                className={inputCls}
                inputMode="decimal"
                aria-label={`Gramas${n}`}
                aria-invalid={e.grams || undefined}
                aria-describedby={describedBy}
                value={r.gramsText}
                onChange={(ev) => patchRow(i, { gramsText: ev.target.value })}
              />
              {partial && <p id={noteId} className={mutedCls}>{estimateNote(entry, r.estimateG)}</p>}
              {e.grams && <p id={gramsErrId} className={errorCls}>Informe as gramas (maior que 0).</p>}
            </label>
            {r.filamentId && (
              <label className="block min-w-0 space-y-1">
                <span className="text-sm text-zinc-500">Rolo{n}</span>
                <select className={inputCls} aria-label={`Rolo${n}`} aria-describedby={options.length === 0 ? `${baseId}-nospool-${i}` : undefined} value={chosen(i) ?? ''} onChange={(ev) => patchRow(i, { spoolId: ev.target.value || null })}>
                  <option value="">Não descontar</option>
                  {options.map((v) => (
                    <option key={v.spool.id} value={v.spool.id}>{v.spool.code} · {formatG(v.remainingG)} · {locationName(v.spool.locationId)}</option>
                  ))}
                </select>
                {options.length === 0 && <p id={`${baseId}-nospool-${i}`} className={mutedCls}>Nenhum rolo ativo deste filamento.</p>}
              </label>
            )}
          </fieldset>
        )
      })}
      {error && <p role="alert" className="text-sm text-danger">Não foi possível descontar: {error}. Tente de novo.</p>}
      <div className="flex gap-2">
        <button className={buttonCls} disabled={busy}>{busy ? 'Descontando…' : 'Descontar'}</button>
        <button type="button" className={secondaryButtonCls} disabled={busy} onClick={onBack}>Voltar</button>
      </div>
    </form>
  )
}

interface OpenState {
  id: string
  part: Part | null
  projectId: string | null
  ask?: boolean
  reprint?: boolean
}

export function FinishedPrintsBanner() {
  const pending = usePendingDeductions()
  const { agents } = useAgents()
  const printers = useLiveQuery(() => repo.printers.list(), [])
  // `reprint`: a peça já tinha desconto, o usuário confirmou descontar de novo; `ask`: aguardando essa resposta
  const [open, setOpen] = useState<OpenState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const sectionRef = useRef<HTMLElement>(null)
  // depois de fechar o formulário: 'card' = botão Descontar do card, 'next' = próximo card ou topo da seção
  const focusAfter = useRef<{ kind: 'card' | 'next'; id: string } | null>(null)

  useEffect(() => {
    const target = focusAfter.current
    if (!target || open) return
    focusAfter.current = null
    const section = sectionRef.current
    if (target.kind === 'card') section?.querySelector<HTMLButtonElement>(`[data-deduct-for="${target.id}"]`)?.focus()
    else (section?.querySelector<HTMLButtonElement>('[data-deduct-for]') ?? section)?.focus()
  }, [open, pending])

  if (pending.length === 0) return null

  const nameOf = (id: string) => printers?.find((p) => p.id === id)?.name ?? 'Impressora'
  const locationOf = (printerId: string) => agents.find((a) => (a.printers ?? []).some((p) => p.printerId === printerId))?.locationId ?? null

  const finish = async (id: string, alreadyMarked = false) => {
    setOpen(null)
    setError(null)
    try {
      if (!alreadyMarked) await markDeducted(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    focusAfter.current = { kind: 'next', id }
    notifyPendingChanged()
  }

  async function startDeduct(h: PrintHistory) {
    setBusy(true)
    setError(null)
    try {
      if (h.projectId && h.partId) {
        const project = await repo.projects.get(h.projectId)
        const part = project?.parts.find((p) => p.id === h.partId)
        if (project && part && partGrams(part) > 0) {
          // cancelada/interrompida: só o formulário com a estimativa; a peça não muda de status nem pergunta reimpressão
          if (isPartial(h)) {
            setOpen({ id: h.id, part, projectId: project.id })
            return
          }
          // a peça só vira "impressa" quando o desconto for gravado (no próprio diálogo); Pular não mexe nela
          if ((await partDeductions(project.id, part.id)).length > 0) {
            setOpen({ id: h.id, part, projectId: project.id, ask: true })
            return
          }
          setOpen({ id: h.id, part, projectId: project.id })
          return
        }
      }
      setOpen({ id: h.id, part: null, projectId: null })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section ref={sectionRef} tabIndex={-1} aria-label="Impressões para baixa no estoque" className="space-y-2 outline-none">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {pending.map((h) => {
        const isOpen = open?.id === h.id
        const partial = isPartial(h)
        const chip = chipLabel(h)
        const useForm = isOpen && !open.ask && (partial || !open.part)
        return (
          <div key={h.id} className={`space-y-2 text-sm ${isOpen ? '' : 'rounded-xl border border-orange-600 bg-white p-4 dark:border-orange-300 dark:bg-zinc-900'}`}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              {chip && <Chip tone={h.result === 'error' ? 'bad' : 'warn'}>{chip}</Chip>}
              <p className="min-w-0 basis-full [overflow-wrap:anywhere] md:basis-0 md:flex-1">{noticeText(h, nameOf(h.printerId))}</p>
            </div>
            {!isOpen && (
              <div className="flex gap-2">
                <button type="button" data-deduct-for={h.id} className={buttonCls} disabled={busy} onClick={() => void startDeduct(h)}>Descontar</button>
                <button type="button" className={secondaryButtonCls} disabled={busy} onClick={() => void finish(h.id)}>Pular</button>
              </div>
            )}
            {isOpen && open.ask && (
              <div className="space-y-2">
                <p>Esta peça já teve desconto. Descontar de novo (reimpressão)?</p>
                <div className="flex gap-2">
                  <button type="button" className={buttonCls} onClick={() => setOpen({ ...open, ask: false, reprint: true })}>Sim, descontar</button>
                  <button type="button" className={secondaryButtonCls} onClick={() => void finish(h.id)}>Não</button>
                </div>
              </div>
            )}
            {isOpen && !open.ask && !partial && open.part && open.projectId && (
              <DeductDialog
                projectId={open.projectId}
                part={open.part}
                deduct={{ markPrinted: true, ...(open.reprint ? { idPrefix: `consume:history:${h.id}` } : {}) }}
                onClose={() => void finish(h.id)}
              />
            )}
            {useForm && (
              <HistoryDeductForm
                key={h.id}
                entry={h}
                partName={open.part?.name ?? null}
                partFilamentIds={(open.part?.materials ?? []).map((m) => m.filamentId)}
                locationId={locationOf(h.printerId)}
                ifs={printerCapabilities(agents, h.printerId).includes('ifs')}
                onDone={() => void finish(h.id, true)}
                onBack={() => { setOpen(null); focusAfter.current = { kind: 'card', id: h.id } }}
              />
            )}
          </div>
        )
      })}
    </section>
  )
}
