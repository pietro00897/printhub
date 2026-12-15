import type { CostSettings, Filament, PrinterLoad } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { isLowStock, type SpoolView } from '../stock/stock'

export interface PickerItem {
  view: SpoolView
  filament: Filament | undefined
  label: string
  empty: boolean
  /** onde o rolo já está carregado (qualquer impressora/slot) */
  loadedAt: { printerId: string; tool: number } | null
  current: boolean
}

export interface PickerGroup {
  key: 'here' | 'other' | 'loaded'
  title: string
  items: PickerItem[]
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Grupos do seletor: "Neste local", "Outros locais", "Já carregados". Só rolos ativos; vazios no fim de cada grupo. */
export function buildPickerGroups(input: {
  views: SpoolView[]
  filaments: Filament[]
  loads: PrinterLoad[]
  here: { printerId: string; tool: number }
  usableLocationId: string | null
  query?: string
}): PickerGroup[] {
  const byFil = new Map(input.filaments.map((f) => [f.id, f]))
  const loadOf = new Map(input.loads.filter((l) => !l.deleted).map((l) => [l.spoolId, l]))
  const q = norm((input.query ?? '').trim())
  const items: PickerItem[] = input.views
    .filter((v) => v.spool.status === 'active')
    .map((view) => {
      const filament = byFil.get(view.spool.filamentId)
      const l = loadOf.get(view.spool.id)
      return {
        view,
        filament,
        label: filament ? filamentLabel(filament) : 'Filamento removido',
        empty: view.remainingG <= 0,
        loadedAt: l ? { printerId: l.printerId, tool: l.tool } : null,
        current: !!l && l.printerId === input.here.printerId && l.tool === input.here.tool,
      }
    })
    .filter((it) => !q || norm(`${it.view.spool.code} ${it.filament ? `${it.filament.type} ${it.filament.colorName} ${it.filament.brand}` : ''}`).includes(q))
  const sort = (a: PickerItem, b: PickerItem) =>
    Number(a.empty) - Number(b.empty) || a.label.localeCompare(b.label, 'pt-BR') || a.view.spool.code.localeCompare(b.view.spool.code)
  const loadedElsewhere = (it: PickerItem) => !!it.loadedAt && !it.current
  const here = items.filter((it) => !loadedElsewhere(it) && !!input.usableLocationId && it.view.spool.locationId === input.usableLocationId).sort(sort)
  const other = items.filter((it) => !loadedElsewhere(it) && !here.includes(it)).sort(sort)
  const loaded = items.filter(loadedElsewhere).sort(sort)
  return ([
    { key: 'here', title: 'Neste local', items: here },
    { key: 'other', title: 'Outros locais', items: other },
    { key: 'loaded', title: 'Já carregados', items: loaded },
  ] as PickerGroup[]).filter((g) => g.items.length > 0)
}

export type CardLoad =
  | { kind: 'single'; code: string; filamentName: string; color: string; remainingG: number; alert: boolean }
  | { kind: 'ifs'; slots: (string | null)[]; count: number; alert: boolean }

/** Resumo só leitura para o card da lista; null quando nada está marcado. */
export function cardLoad(input: {
  printerId: string
  ifs: boolean
  loads: PrinterLoad[]
  views: SpoolView[]
  filaments: Filament[]
  settings: CostSettings
}): CardLoad | null {
  const usable = (tool: number) => {
    const l = input.loads.find((x) => !x.deleted && x.printerId === input.printerId && x.tool === tool)
    const v = l ? input.views.find((x) => x.spool.id === l.spoolId && x.spool.status !== 'archived') : undefined
    return v ? { view: v, filament: input.filaments.find((f) => f.id === v.spool.filamentId) } : null
  }
  const alertOf = (v: SpoolView) => v.spool.status === 'empty' || v.remainingG <= 0 || isLowStock(v.remainingG, input.settings)
  if (!input.ifs) {
    const s = usable(0)
    if (!s) return null
    return {
      kind: 'single',
      code: s.view.spool.code,
      filamentName: s.filament ? `${s.filament.type} ${s.filament.colorName}` : 'Filamento removido',
      color: s.filament?.colorHex ?? '#999999',
      remainingG: s.view.remainingG,
      alert: alertOf(s.view),
    }
  }
  const slots = [0, 1, 2, 3].map(usable)
  const count = slots.filter(Boolean).length
  if (!count) return null
  return {
    kind: 'ifs',
    slots: slots.map((s) => (s ? (s.filament?.colorHex ?? '#999999') : null)),
    count,
    alert: slots.some((s) => s && alertOf(s.view)),
  }
}
