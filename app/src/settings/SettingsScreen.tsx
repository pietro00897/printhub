import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import { newId } from '../domain/ids'
import { DEFAULT_PRINTER_AI, type AiSensitivity, type Agent, type CostSettings, type PrinterProfile, type SalesChannel, type SlicePresets, type SlicerKind } from '../domain/types'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { presetOptions, printerSlicer } from '../agents/agentsClient'
import { useAgents } from '../agents/useAgents'
import { AgentsSection } from './AgentsSection'
import { LocationsSection } from './LocationsSection'
import { PasswordSection } from './PasswordSection'
import { NotificationsSection } from './NotificationsSection'

const card = 'grid gap-3 rounded-xl bg-white p-4 shadow-sm md:grid-cols-2 dark:bg-zinc-900'

function CostForm({ initial }: { initial: CostSettings }) {
  const [s, setS] = useState(initial)
  const [saved, setSaved] = useState(false)
  const set = (patch: Partial<CostSettings>) => {
    setS({ ...s, ...patch })
    setSaved(false)
  }
  return (
    <form
      className={card}
      onSubmit={async (e) => {
        e.preventDefault()
        await repo.settings.save(s)
        setSaved(true)
      }}
    >
      <MoneyInput label="Tarifa de energia (R$/kWh)" cents={s.energyCentsPerKwh} onChange={(energyCentsPerKwh) => set({ energyCentsPerKwh })} />
      <MoneyInput label="Valor da sua hora (R$)" cents={s.laborCentsPerHour} onChange={(laborCentsPerHour) => set({ laborCentsPerHour })} />
      <NumberInput label="Taxa de falha (%)" value={s.failureRatePct} onChange={(failureRatePct) => set({ failureRatePct })} />
      <NumberInput label="Margem padrão (%)" value={s.marginPct} onChange={(marginPct) => set({ marginPct })} />
      <MoneyInput label="Embalagem padrão" cents={s.packagingCents} onChange={(packagingCents) => set({ packagingCents })} />
      <NumberInput label="Validade do orçamento (dias)" value={s.quoteValidityDays} onChange={(quoteValidityDays) => set({ quoteValidityDays })} />
      <NumberInput label="Estoque baixo abaixo de (g)" value={s.lowStockG ?? 150} onChange={(lowStockG) => set({ lowStockG })} />
      <TextInput label="Nome no orçamento" value={s.headerName} onChange={(headerName) => set({ headerName })} />
      <TextInput label="Contato no orçamento" value={s.headerContact} onChange={(headerContact) => set({ headerContact })} />
      <div className="flex items-center gap-3 md:col-span-2">
        <button className={buttonCls}>Salvar custos</button>
        {saved && <span className="text-sm text-green-700">Salvo.</span>}
      </div>
    </form>
  )
}

const PRESET_FIELDS: { key: keyof SlicePresets; label: string }[] = [
  { key: 'machine', label: 'Perfil de máquina' },
  { key: 'process', label: 'Perfil de processo' },
  { key: 'filament', label: 'Perfil de filamento' },
]

function PresetField({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  if (options.length === 0) return <TextInput label={label} value={value} onChange={onChange} />
  const list = value && !options.includes(value) ? [value, ...options] : options
  return (
    <Field label={label}>
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Nenhum</option>
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </Field>
  )
}

function PrinterRow({ printer, agents }: { printer: PrinterProfile; agents: Agent[] }) {
  const [p, setP] = useState(printer)
  const slicer = printerSlicer(p)
  const ai = { ...DEFAULT_PRINTER_AI, ...p.ai }
  const setAi = (patch: Partial<typeof ai>) => setP({ ...p, ai: { ...ai, ...patch } })
  const setPreset = (key: keyof SlicePresets, value: string) => setP({ ...p, slicer, slicePresets: { ...p.slicePresets, [key]: value || undefined } })
  return (
    <form aria-label={`Impressora ${printer.name}`} className={card} onSubmit={(e) => { e.preventDefault(); void repo.printers.save(p) }}>
      <TextInput label="Nome" value={p.name} onChange={(name) => setP({ ...p, name })} />
      <NumberInput label="Potência média (W)" value={p.powerW} onChange={(powerW) => setP({ ...p, powerW })} />
      <MoneyInput label="Valor de compra" cents={p.purchaseCents} onChange={(purchaseCents) => setP({ ...p, purchaseCents })} />
      <NumberInput label="Vida útil (h)" value={p.lifeHours} onChange={(lifeHours) => setP({ ...p, lifeHours })} />
      <MoneyInput label="Manutenção por hora" cents={p.maintenanceCentsPerHour} onChange={(maintenanceCentsPerHour) => setP({ ...p, maintenanceCentsPerHour })} />
      <Field label="Fatiador">
        <select className={inputCls} value={slicer} onChange={(e) => setP({ ...p, slicer: e.target.value as SlicerKind })}>
          <option value="orca">Orca Slicer</option>
          <option value="orca-flashforge">Orca-Flashforge</option>
        </select>
      </Field>
      {PRESET_FIELDS.map(({ key, label }) => (
        <PresetField key={key} label={label} value={p.slicePresets?.[key] ?? ''} options={presetOptions(agents, slicer, key)} onChange={(v) => setPreset(key, v)} />
      ))}
      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input type="checkbox" checked={ai.enabled} onChange={(e) => setAi({ enabled: e.target.checked })} />
        IA de falhas
      </label>
      <Field label="Sensibilidade da IA">
        <select className={inputCls} value={ai.sensitivity} onChange={(e) => setAi({ sensitivity: e.target.value as AiSensitivity })}>
          <option value="baixa">Baixa</option>
          <option value="media">Média</option>
          <option value="alta">Alta</option>
        </select>
      </Field>
      <NumberInput label="Pausar sozinho após (min)" value={ai.autoPauseMin} onChange={(autoPauseMin) => setAi({ autoPauseMin: Math.max(0, autoPauseMin) })} />
      <p className="text-xs text-zinc-500 md:col-span-2">0 = só avisar, sem pausar sozinho.</p>
      <div className="flex items-end gap-2">
        <button className={buttonCls}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => void repo.printers.remove(p.id)}>Remover</button>
      </div>
    </form>
  )
}

function ChannelRow({ channel }: { channel: SalesChannel }) {
  const [c, setC] = useState(channel)
  return (
    <form aria-label={`Canal ${channel.name}`} className={card} onSubmit={(e) => { e.preventDefault(); void repo.channels.save(c) }}>
      <TextInput label="Nome" value={c.name} onChange={(name) => setC({ ...c, name })} />
      <NumberInput label="Comissão (%)" value={c.commissionPct} onChange={(commissionPct) => setC({ ...c, commissionPct })} />
      <MoneyInput label="Taxa fixa por venda" cents={c.fixedFeeCents} onChange={(fixedFeeCents) => setC({ ...c, fixedFeeCents })} />
      <div className="flex items-end gap-2">
        <button className={buttonCls}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => void repo.channels.remove(c.id)}>Remover</button>
      </div>
    </form>
  )
}

export function SettingsScreen({ onLogout, changePassword }: { onLogout?: () => void; changePassword?: (password: string) => Promise<void> }) {
  const settings = useLiveQuery(() => repo.settings.get(SETTINGS_ID), [])
  const printers = useLiveQuery(() => repo.printers.list(), []) ?? []
  const channels = useLiveQuery(() => repo.channels.list(), []) ?? []
  const { agents } = useAgents()
  if (!settings) return <p>Carregando…</p>

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold">Configurações</h1>
      <section className="space-y-3">
        <h2 className="text-lg font-bold">Custos</h2>
        <CostForm initial={settings} />
      </section>

      <LocationsSection />

      <AgentsSection />

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Impressoras</h2>
        {printers.map((p) => <PrinterRow key={p.id} printer={p} agents={agents} />)}
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={() => void repo.printers.save({ id: newId(), name: 'Nova impressora', powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 50, updatedAt: '', deleted: false })}
        >
          Adicionar impressora
        </button>
      </section>

      <NotificationsSection />

      <section className="space-y-3">
        <h2 className="text-lg font-bold">Canais de venda</h2>
        <p className="text-xs text-zinc-500">Confira as taxas atuais de cada marketplace: elas mudam com frequência.</p>
        {channels.map((c) => <ChannelRow key={c.id} channel={c} />)}
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={() => void repo.channels.save({ id: newId(), name: 'Novo canal', commissionPct: 0, fixedFeeCents: 0, updatedAt: '', deleted: false })}
        >
          Adicionar canal
        </button>
      </section>

      {changePassword && <PasswordSection changePassword={changePassword} />}

      {onLogout && (
        <button type="button" className={secondaryButtonCls} onClick={onLogout}>Sair</button>
      )}
    </div>
  )
}
