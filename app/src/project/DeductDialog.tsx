import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { getDeviceLocation } from '../db/deviceLocation'
import type { Part } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { formatG } from '../stock/format'
import { suggestAllocations, usableLocationId } from '../stock/stock'
import { deductForPart, type DeductForPartOptions } from '../stock/stockService'
import { useStock } from '../stock/useStock'

export function DeductDialog({ projectId, part, onClose, deduct }: { projectId: string; part: Part; onClose: () => void; deduct?: DeductForPartOptions }) {
  const stock = useStock()
  const deviceLocationId = useLiveQuery(() => getDeviceLocation(), [])
  const [busy, setBusy] = useState(false)
  const copies = part.quantity + part.reprints
  // undefined = ainda não escolhido (vale a sugestão); null = "Não descontar"
  const [overrides, setOverrides] = useState<Record<number, string | null>>({})
  const defaults = useMemo(
    () => (stock && deviceLocationId !== undefined ? suggestAllocations(part.materials, copies, stock.views, usableLocationId(stock.locations, deviceLocationId)) : null),
    [stock, deviceLocationId, part.materials, copies],
  )
  if (!stock || !defaults) return null

  const chosen = (i: number) => (i in overrides ? overrides[i] : defaults[i].spoolId)
  const label = (filamentId: string) => {
    const f = stock.filaments.find((x) => x.id === filamentId)
    return f ? filamentLabel(f) : 'Filamento removido'
  }
  const locationName = (id: string) => stock.locations.find((l) => l.id === id)?.name ?? ''

  return (
    <form
      aria-label="Descontar do estoque"
      className="space-y-3 rounded-lg border border-orange-300 bg-white p-3 dark:border-orange-700 dark:bg-zinc-900"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy) return
        setBusy(true)
        const allocations = defaults.map((a, i) => ({ ...a, spoolId: chosen(i) ?? null }))
        const saving = deduct
          ? deductForPart(projectId, part.id, allocations, undefined, undefined, deduct)
          : deductForPart(projectId, part.id, allocations)
        saving.then(onClose, () => setBusy(false))
      }}
    >
      <h3 className="font-semibold">Descontar do estoque: {part.name}</h3>
      {defaults.map((a, i) => {
        const options = stock.views.filter((v) => v.spool.status === 'active' && v.spool.filamentId === a.filamentId)
        return (
          <label key={i} className="block space-y-1">
            <span className="text-sm text-zinc-500">{label(a.filamentId)}: {formatG(a.grams)}</span>
            <select
              className={inputCls}
              aria-label={`Rolo para ${label(a.filamentId)}`}
              value={chosen(i) ?? ''}
              onChange={(e) => setOverrides({ ...overrides, [i]: e.target.value || null })}
            >
              <option value="">Não descontar</option>
              {options.map((v) => (
                <option key={v.spool.id} value={v.spool.id}>
                  {v.spool.code} · {formatG(v.remainingG)} · {locationName(v.spool.locationId)}
                </option>
              ))}
            </select>
          </label>
        )
      })}
      <div className="flex gap-2">
        <button className={buttonCls} disabled={busy}>Descontar</button>
        <button type="button" className={secondaryButtonCls} disabled={busy} onClick={onClose}>Pular</button>
      </div>
    </form>
  )
}
