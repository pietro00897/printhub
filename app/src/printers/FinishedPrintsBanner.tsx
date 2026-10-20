import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { useAgents } from '../agents/useAgents'
import { repo } from '../db/repo'
import type { Part, PrintHistory } from '../domain/types'
import { DeductDialog } from '../project/DeductDialog'
import { partGrams } from '../project/record'
import { filamentLabel } from '../quote/form'
import { formatG } from '../stock/format'
import { suggestAllocations, usableLocationId } from '../stock/stock'
import { consumeSpool, partDeductions } from '../stock/stockService'
import { useStock } from '../stock/useStock'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { markDeducted } from './printersClient'
import { notifyPendingChanged, usePendingDeductions } from './usePendingDeductions'

const totalGrams = (h: PrintHistory): number => (h.grams ?? []).reduce((sum, g) => sum + g.grams, 0)

const parseGrams = (text: string): number => {
  const n = Number(text.trim().replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

interface Row {
  tool: number
  gramsText: string
  filamentId: string
  /** undefined = vale a sugestão; null = "Não descontar" */
  spoolId?: string | null
}

/** Baixa sem peça: o usuário diz o filamento de cada ferramenta; as gramas vêm do histórico (ou à mão). */
function HistoryDeductForm({ entry, locationId, onDone, onBack }: { entry: PrintHistory; locationId: string | null; onDone: () => void; onBack: () => void }) {
  const stock = useStock()
  const [rows, setRows] = useState<Row[]>(() =>
    entry.grams && entry.grams.length > 0
      ? entry.grams.map((g) => ({ tool: g.tool, gramsText: String(Math.round(g.grams * 10) / 10), filamentId: '' }))
      : [{ tool: 0, gramsText: '', filamentId: '' }],
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const usableLocation = stock ? usableLocationId(stock.locations, locationId) : null

  const suggested = useMemo(
    () =>
      rows.map((r) =>
        stock && r.filamentId
          ? (suggestAllocations([{ filamentId: r.filamentId, grams: Math.max(parseGrams(r.gramsText), 1) }], 1, stock.views, usableLocation)[0]?.spoolId ?? null)
          : null,
      ),
    [rows, stock, usableLocation],
  )
  if (!stock) return null

  const chosen = (i: number) => (rows[i].spoolId !== undefined ? rows[i].spoolId : suggested[i])
  const patchRow = (i: number, p: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))
  const locationName = (id: string) => stock.locations.find((l) => l.id === id)?.name ?? ''

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      for (const [i, r] of rows.entries()) {
        const spoolId = chosen(i)
        const grams = parseGrams(r.gramsText)
        if (!spoolId || !(grams > 0)) continue
        // id determinístico: repetir a baixa da mesma impressão não duplica
        await consumeSpool(spoolId, grams, { id: `consume:history:${entry.id}:${r.tool}`, note: `Impressão: ${entry.fileName}` })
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
      className="space-y-3 rounded-xl border border-orange-600 bg-white p-4 dark:border-orange-300 dark:bg-zinc-900"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) void submit()
      }}
    >
      <h3 className="font-[650]">Descontar do estoque: {entry.fileName}</h3>
      {rows.map((r, i) => {
        const options = r.filamentId ? stock.views.filter((v) => v.spool.status === 'active' && v.spool.filamentId === r.filamentId) : []
        const n = rows.length > 1 ? ` ${i + 1}` : ''
        return (
          <fieldset key={i} className="space-y-2">
            <label className="block space-y-1">
              <span className="text-sm text-zinc-500">Filamento{n}</span>
              <select className={inputCls} aria-label={`Filamento${n}`} value={r.filamentId} onChange={(e) => patchRow(i, { filamentId: e.target.value, spoolId: undefined })}>
                <option value="">Escolher…</option>
                {stock.filaments.map((f) => <option key={f.id} value={f.id}>{filamentLabel(f)}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-sm text-zinc-500">Gramas{n}</span>
              <input className={inputCls} inputMode="decimal" aria-label={`Gramas${n}`} value={r.gramsText} onChange={(e) => patchRow(i, { gramsText: e.target.value })} />
            </label>
            {r.filamentId && (
              <label className="block space-y-1">
                <span className="text-sm text-zinc-500">Rolo{n}</span>
                <select className={inputCls} aria-label={`Rolo${n}`} value={chosen(i) ?? ''} onChange={(e) => patchRow(i, { spoolId: e.target.value || null })}>
                  <option value="">Não descontar</option>
                  {options.map((v) => (
                    <option key={v.spool.id} value={v.spool.id}>{v.spool.code} · {formatG(v.remainingG)} · {locationName(v.spool.locationId)}</option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
        )
      })}
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button className={buttonCls} disabled={busy}>Descontar</button>
        <button type="button" className={secondaryButtonCls} disabled={busy} onClick={onBack}>Voltar</button>
      </div>
    </form>
  )
}

export function FinishedPrintsBanner() {
  const pending = usePendingDeductions()
  const { agents } = useAgents()
  const printers = useLiveQuery(() => repo.printers.list(), [])
  // `reprint`: a peça já tinha desconto, o usuário confirmou descontar de novo; `ask`: aguardando essa resposta
  const [open, setOpen] = useState<{ id: string; part: Part | null; projectId: string | null; ask?: boolean; reprint?: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (pending.length === 0) return null

  const nameOf = (id: string) => printers?.find((p) => p.id === id)?.name ?? 'Impressora'
  const locationOf = (printerId: string) => agents.find((a) => (a.printers ?? []).some((p) => p.printerId === printerId))?.locationId ?? null

  const finish = async (id: string) => {
    setOpen(null)
    setError(null)
    try {
      await markDeducted(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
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
    <section aria-label="Impressões terminadas" className="space-y-2">
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      {pending.map((h) => {
        const g = totalGrams(h)
        const isOpen = open?.id === h.id
        return (
          <div key={h.id} className={`space-y-2 text-sm ${isOpen ? "" : "rounded-xl border border-orange-600 bg-white p-4 dark:border-orange-300 dark:bg-zinc-900"}`}>
            <p>
              {nameOf(h.printerId)} terminou {h.fileName} — descontar {g > 0 ? `${Math.round(g)} g ` : ''}do estoque?
            </p>
            {!isOpen && (
              <div className="flex gap-2">
                <button type="button" className={buttonCls} disabled={busy} onClick={() => void startDeduct(h)}>Descontar</button>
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
            {isOpen && !open.ask && open.part && open.projectId && (
              <DeductDialog
                projectId={open.projectId}
                part={open.part}
                deduct={{ markPrinted: true, ...(open.reprint ? { idPrefix: `consume:history:${h.id}` } : {}) }}
                onClose={() => void finish(h.id)}
              />
            )}
            {isOpen && !open.part && <HistoryDeductForm entry={h} locationId={locationOf(h.printerId)} onDone={() => void finish(h.id)} onBack={() => setOpen(null)} />}
          </div>
        )
      })}
    </section>
  )
}
