import { normalizePrinterAi, validAutoPauseMin, MAX_AUTO_PAUSE_MIN } from '../../../shared/aiPolicy'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import { newId } from '../domain/ids'
import { DEFAULT_PRINTER_AI, type AiSensitivity, type Agent, type CostSettings, type PrinterProfile, type SalesChannel, type SlicePresets, type SlicerKind } from '../domain/types'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { focusFirstInvalid } from '../ui/formValidity'
import { PlusIcon } from '../ui/icons'
import { PageHeader, SectionTitle, dialogCls, surfaceCls } from '../ui/layout'
import { presetOptions, printerSlicer } from '../agents/agentsClient'
import { useAgents } from '../agents/useAgents'
import { AgentsSection } from './AgentsSection'
import { DEFAULT_FILL_PERCENT, DEFAULT_GRAMS_PER_HOUR } from '../quote/estimate'
import { PdfStylePicker } from './PdfStylePicker'
import { LocationsSection } from './LocationsSection'
import { PasswordSection } from './PasswordSection'
import { DeleteAccountSection } from './DeleteAccountSection'
import { LogoutSection } from './LogoutSection'
import { NotificationsSection } from './NotificationsSection'
import { DraftNotice } from '../draft/DraftNotice'
import { PRINTERS_SECTION, hashParam } from './configLinks'
import { useDraft } from '../draft/useDraft'

const grid = 'grid gap-x-4 gap-y-3 md:grid-cols-2'
const card = `p-4 ${grid} ${surfaceCls}`

const statusCls = 'text-sm text-green-800 dark:text-green-300'

/** Grava só o `patch`, mesclado sobre o registro mais recente do banco. */
async function saveSettingsPatch(patch: Partial<CostSettings>) {
  const cur = await repo.settings.get(SETTINGS_ID)
  if (!cur) return
  await repo.settings.save({ ...cur, ...patch })
}

function CostForm({ initial }: { initial: CostSettings }) {
  // Só os campos deste formulário viram rascunho (o resto das Config não passa por aqui).
  const { value: s, setValue: setS, recovered, clear, discard } = useDraft('settings:cost', () => ({
    energyCentsPerKwh: initial.energyCentsPerKwh, laborCentsPerHour: initial.laborCentsPerHour, failureRatePct: initial.failureRatePct,
    marginPct: initial.marginPct, packagingCents: initial.packagingCents, quoteValidityDays: initial.quoteValidityDays,
    lowStockG: initial.lowStockG, estimateFillPercent: initial.estimateFillPercent,
  }))
  const [saved, setSaved] = useState(false)
  const set = (patch: Partial<CostSettings>) => {
    setS({ ...s, ...patch })
    setSaved(false)
  }
  const fill = s.estimateFillPercent ?? DEFAULT_FILL_PERCENT
  const fillOk = Number.isInteger(fill) && fill >= 5 && fill <= 100
  return (
    <form
      className={grid}
      // Qualquer digitação (até apagar o campo, que não muda o valor) tira o "Custos salvos."
      onInput={() => setSaved(false)}
      onSubmit={async (e) => {
        e.preventDefault()
        // Campo vazio ou fora da faixa fica marcado (aria-invalid): não salva nem diz "Custos salvos."
        if (focusFirstInvalid(e.currentTarget) || !fillOk) {
          setSaved(false)
          if (!fillOk) document.getElementById('estimate-fill')?.focus()
          return
        }
        await saveSettingsPatch({
          energyCentsPerKwh: s.energyCentsPerKwh,
          laborCentsPerHour: s.laborCentsPerHour,
          failureRatePct: s.failureRatePct,
          marginPct: s.marginPct,
          packagingCents: s.packagingCents,
          quoteValidityDays: s.quoteValidityDays,
          lowStockG: s.lowStockG,
          estimateFillPercent: s.estimateFillPercent,
        })
        clear()
        setSaved(true)
      }}
    >
      <div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={discard} /></div>
      <MoneyInput label="Tarifa de energia (R$/kWh)" min={0} cents={s.energyCentsPerKwh} onChange={(energyCentsPerKwh) => set({ energyCentsPerKwh })} />
      <MoneyInput label="Valor da sua hora (R$)" min={0} cents={s.laborCentsPerHour} onChange={(laborCentsPerHour) => set({ laborCentsPerHour })} />
      <NumberInput label="Taxa de falha (%)" min={0} max={100} value={s.failureRatePct} onChange={(failureRatePct) => set({ failureRatePct })} />
      <NumberInput label="Margem padrão (%)" min={0} value={s.marginPct} onChange={(marginPct) => set({ marginPct })} />
      <MoneyInput label="Embalagem padrão" min={0} cents={s.packagingCents} onChange={(packagingCents) => set({ packagingCents })} />
      <NumberInput label="Validade do orçamento (dias)" min={1} value={s.quoteValidityDays} onChange={(quoteValidityDays) => set({ quoteValidityDays })} />
      <NumberInput label="Estoque baixo abaixo de (g)" min={0} value={s.lowStockG ?? 150} onChange={(lowStockG) => set({ lowStockG })} />
      <NumberInput
        id="estimate-fill"
        label="Preenchimento efetivo da estimativa (%)"
        value={fill}
        onChange={(estimateFillPercent) => set({ estimateFillPercent })}
        help="Inclui paredes e preenchimento. Calibre comparando com peças que você já fatiou."
        error={fillOk ? undefined : 'Use um número de 5 a 100.'}
      />
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button className={buttonCls}>Salvar custos</button>
        <p role="status" className={statusCls}>{saved ? 'Custos salvos.' : ''}</p>
      </div>
    </form>
  )
}

function PdfSection({ initial }: { initial: CostSettings }) {
  const { value: header, setValue: setHeader, recovered, clear, discard } = useDraft('settings:pdf-header', () => ({ name: initial.headerName, contact: initial.headerContact }))
  const { name, contact } = header
  const [style, setStyle] = useState(initial.pdfStyle ?? 'placa')
  const [savedHeader, setSavedHeader] = useState(false)
  const [savedStyle, setSavedStyle] = useState(false)
  return (
    <section className="space-y-4">
      <SectionTitle>Orçamento em PDF</SectionTitle>
      <form
        className={grid}
        onSubmit={async (e) => {
          e.preventDefault()
          await saveSettingsPatch({ headerName: name, headerContact: contact })
          clear()
          setSavedHeader(true)
        }}
      >
<div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={discard} /></div>
        <TextInput label="Nome no orçamento" value={name} onChange={(v) => { setHeader({ ...header, name: v }); setSavedHeader(false) }} />
        <TextInput label="Contato no orçamento" value={contact} onChange={(v) => { setHeader({ ...header, contact: v }); setSavedHeader(false) }} />
        <div className="flex flex-wrap items-center gap-3 md:col-span-2">
          <button className={buttonCls}>Salvar nome e contato</button>
          <p role="status" className={statusCls}>{savedHeader ? 'Nome e contato salvos.' : ''}</p>
        </div>
      </form>
      <div className="space-y-3">
        <h3 id="pdf-style-title" className="text-sm font-semibold">Estilo do PDF</h3>
        <p className="text-[12.5px] text-zinc-500">Escolha um estilo: ele é salvo na hora.</p>
        <p role="status" className={statusCls}>{savedStyle ? 'Estilo salvo.' : ''}</p>
        <PdfStylePicker
          labelledBy="pdf-style-title"
          value={style}
          onChange={async (pdfStyle) => {
            setStyle(pdfStyle)
            setSavedStyle(false)
            await saveSettingsPatch({ pdfStyle })
            setSavedStyle(true)
          }}
        />
      </div>
    </section>
  )
}

const PRESET_FIELDS: { key: keyof SlicePresets; label: string }[] = [
  { key: 'machine', label: 'Perfil de máquina' },
  { key: 'process', label: 'Perfil de processo' },
  { key: 'filament', label: 'Perfil de filamento' },
]

function PresetField({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  if (options.length === 0) return <TextInput id={id} label={label} value={value} onChange={onChange} />
  const list = value && !options.includes(value) ? [value, ...options] : options
  return (
    <Field label={label}>
      <select id={id} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Nenhum</option>
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </Field>
  )
}

/** Impressora pedida pelo link de aviso: `#/config?impressora={id}` (HashRouter). */
const wantedPrinterId = () => hashParam('impressora')

/**
 * Impressora nova: manutenção de impressora simples (R$ 0,20/h) e, sem agente na conta, IA de falhas
 * desligada (ela só funciona com o agente).
 */
function newPrinter(hasAgent: boolean): PrinterProfile {
  return {
    id: newId(), name: 'Nova impressora', powerW: 150, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 20,
    ai: { ...DEFAULT_PRINTER_AI, enabled: hasAgent }, updatedAt: '', deleted: false,
  }
}

const presetFieldId = (printerId: string, key: keyof SlicePresets) => `printer-${printerId}-preset-${key}`

/** Confirmação inline antes de remover (o padrão do app: Confirmar remoção / Cancelar). */
function RemoveConfirm({ label, question, onConfirm, onCancel }: { label: string; question: string; onConfirm: () => void; onCancel: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancelRef.current?.focus() }, [])
  return (
    <div role="alertdialog" aria-label={label} className={`space-y-2 p-3 md:col-span-2 ${dialogCls}`}>
      <p className="text-sm">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonCls} onClick={onConfirm}>Confirmar remoção</button>
        <button ref={cancelRef} type="button" className={secondaryButtonCls} onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  )
}

/** Copia o id da impressora (o agente precisa dele no agent.json). */
function CopyId({ id }: { id: string }) {
  const [msg, setMsg] = useState<string | null>(null)
  return (
    <div className="space-y-1 md:col-span-2">
      <span className="text-[13px] font-medium text-zinc-500">Id da impressora (para o agente)</span>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all rounded-md bg-zinc-100 px-2 py-1 text-sm select-all dark:bg-zinc-800">{id}</code>
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(id)
              setMsg('Id copiado.')
            } catch {
              setMsg('Não deu para copiar: selecione o id e copie.')
            }
          }}
        >
          Copiar id
        </button>
        <span role="status" className="text-[12.5px] text-zinc-500">{msg ?? ''}</span>
      </div>
    </div>
  )
}

const helpCls = 'mt-1 mb-0 text-[12.5px] text-zinc-500'

function PrinterRow({ printer, agents }: { printer: PrinterProfile; agents: Agent[] }) {
  const { value: draft, setValue: setDraft, recovered, clear, discard } = useDraft(`printer:${printer.id}`, () => ({
    p: { ...printer, ai: normalizePrinterAi(printer.ai) },
    pauseText: String(normalizePrinterAi(printer.ai).autoPauseMin),
  }))
  const { p, pauseText } = draft
  const [saved, setSaved] = useState(false)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const setP = (next: typeof p) => { setDraft((d) => ({ ...d, p: next })); setSaved(false) }
  const setPauseText = (text: string) => setDraft((d) => ({ ...d, pauseText: text }))
  const slicer = printerSlicer(p)
  const formRef = useRef<HTMLFormElement>(null)
  const wanted = useRef(wantedPrinterId() === printer.id)
  // "Agente e IA": aberto quando a conta tem agente ou quando o aviso de perfis trouxe até aqui;
  // fechado por padrão sem agente, porque esses campos não servem sem ele. Quem abre/fecha decide.
  const [advancedOverride, setAdvancedOverride] = useState<boolean | null>(null)
  const advancedOpen = advancedOverride ?? (wanted.current || agents.length > 0)
  const optionsKey = `${presetOptions(agents, slicer, 'machine').length > 0}-${presetOptions(agents, slicer, 'process').length > 0}`
  // Vindo do aviso de perfis: rola até a impressora e foca o primeiro perfil vazio. Se a lista de
  // perfis do agente chegar depois e trocar o campo, devolve o foco só quando ele se perdeu.
  useEffect(() => {
    if (!wanted.current) return
    const form = formRef.current
    if (!form) return
    const active = document.activeElement
    if (active && active !== document.body && form.contains(active)) return
    form.scrollIntoView?.({ block: 'start' })
    const key: keyof SlicePresets = !p.slicePresets?.machine ? 'machine' : 'process'
    document.getElementById(presetFieldId(p.id, key))?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey])
  // Vindo de "Editar" na tela da impressora: rola até ela e foca o nome.
  useEffect(() => {
    if (hashParam('editar') !== printer.id) return
    formRef.current?.scrollIntoView?.({ block: 'start' })
    document.getElementById(`printer-name-${printer.id}`)?.focus()
  }, [printer.id])
  const ai = p.ai
  const pauseOk = validAutoPauseMin(ai.autoPauseMin)
  const setAi = (patch: Partial<typeof ai>) => setP({ ...p, ai: { ...ai, ...patch } })
  const setPreset = (key: keyof SlicePresets, value: string) => setP({ ...p, slicer, slicePresets: { ...p.slicePresets, [key]: value || undefined } })
  const speed = p.gramsPerHour ?? DEFAULT_GRAMS_PER_HOUR
  const speedOk = speed >= 1 && speed <= 200
  const nameOk = p.name.trim() !== ''
  return (
    <form
      ref={formRef}
      id={`printer-${printer.id}`}
      aria-label={`Impressora ${printer.name}`}
      className={card}
      onInput={() => setSaved(false)}
      onSubmit={(e) => {
        e.preventDefault()
        if (!nameOk || !speedOk || !pauseOk) {
          const bad = !nameOk ? `printer-name-${p.id}` : !speedOk ? `printer-gph-${p.id}` : `printer-ai-delay-${p.id}`
          if (bad === `printer-ai-delay-${p.id}`) setAdvancedOverride(true)
          document.getElementById(bad)?.focus()
          return
        }
        if (focusFirstInvalid(e.currentTarget)) return
        void repo.printers.save({ ...p, name: p.name.trim() }).then(() => {
          clear()
          setSaved(true)
        })
      }}
    >
<div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={discard} /></div>
      <TextInput id={`printer-name-${p.id}`} label="Nome" value={p.name} onChange={(name) => setP({ ...p, name })} error={nameOk ? undefined : 'Dê um nome para a impressora.'} />
      <NumberInput label="Potência média (W)" min={0} value={p.powerW} onChange={(powerW) => setP({ ...p, powerW })}
        help="Média real durante a impressão, não a da fonte. A1 Mini: uns 80 W; Ender: 100 a 150 W." />
      <MoneyInput label="Valor de compra" min={0} cents={p.purchaseCents} onChange={(purchaseCents) => setP({ ...p, purchaseCents })} />
      <NumberInput label="Vida útil (h)" min={1} value={p.lifeHours} onChange={(lifeHours) => setP({ ...p, lifeHours })}
        help="Em quantas horas de uso ela se paga. 5000 h é um bom começo." />
      <MoneyInput label="Manutenção por hora" min={0} cents={p.maintenanceCentsPerHour} onChange={(maintenanceCentsPerHour) => setP({ ...p, maintenanceCentsPerHour })}
        help="Bico, correia, PTFE. Impressora simples: R$ 0,10 a R$ 0,30 por hora." />
      <NumberInput
        id={`printer-gph-${p.id}`}
        label="Velocidade média (g/h)"
        value={speed}
        onChange={(gramsPerHour) => setP({ ...p, gramsPerHour })}
        help="Quantos gramas ela imprime por hora, em média. Serve para estimar o tempo de .stl e .obj."
        error={speedOk ? undefined : 'Use um número de 1 a 200.'}
      />
      <details
        className="group md:col-span-2"
        open={advancedOpen}
        onToggle={(e) => setAdvancedOverride(e.currentTarget.open)}
      >
        <summary className="cursor-pointer py-1 font-semibold">Agente e IA (opcional)</summary>
        <p className={helpCls}>Só servem com o agente instalado: fatiar pelo app e a IA que vigia falhas. Para orçar, não precisa mexer aqui.</p>
        <div className={`mt-3 ${grid}`}>
          <Field label="Fatiador">
            <select className={inputCls} value={slicer} onChange={(e) => setP({ ...p, slicer: e.target.value as SlicerKind })}>
              <option value="orca">Orca Slicer</option>
              <option value="orca-flashforge">Orca-Flashforge</option>
            </select>
          </Field>
          {PRESET_FIELDS.map(({ key, label }) => (
            <PresetField key={key} id={presetFieldId(p.id, key)} label={label} value={p.slicePresets?.[key] ?? ''} options={presetOptions(agents, slicer, key)} onChange={(v) => setPreset(key, v)} />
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
          <div>
            <Field label="Pausar sozinho após (min)">
              <input id={`printer-ai-delay-${p.id}`} className={inputCls} inputMode="decimal" value={pauseText}
                aria-invalid={pauseOk ? undefined : true} aria-describedby={`printer-ai-delay-help-${p.id}`}
                onChange={(e) => {
                  const text = e.target.value
                  setPauseText(text)
                  setAi({ autoPauseMin: text.trim() === '' ? NaN : Number(text.replace(',', '.')) })
                }} />
            </Field>
            <p id={`printer-ai-delay-help-${p.id}`} className={`mt-1 mb-0 text-[12.5px] ${pauseOk ? 'text-zinc-500' : 'text-danger'}`}>
              {pauseOk ? `0 = só avisar, sem pausar sozinho. Máximo: ${MAX_AUTO_PAUSE_MIN} minutos.` : `Use um número de 0 a ${MAX_AUTO_PAUSE_MIN}. O alerta vale por até 2 horas.`}
            </p>
          </div>
          <CopyId id={p.id} />
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button className={buttonCls} disabled={!speedOk || !pauseOk}>Salvar</button>
        {!confirmingRemove && <button type="button" className={secondaryButtonCls} onClick={() => setConfirmingRemove(true)}>Remover</button>}
        <p role="status" className={statusCls}>{saved ? 'Impressora salva.' : ''}</p>
      </div>
      {confirmingRemove && (
        <RemoveConfirm
          label={`Remover ${printer.name}`}
          question={`Remover a impressora ${printer.name}? Orçamentos já enviados não mudam. Nos rascunhos que usam ela, você vai escolher outra.`}
          onCancel={() => setConfirmingRemove(false)}
          onConfirm={() => { discard(); void repo.printers.remove(p.id) }}
        />
      )}
    </form>
  )
}

function ChannelRow({ channel }: { channel: SalesChannel }) {
  const { value: c, setValue: setC, recovered, clear, discard } = useDraft(`channel:${channel.id}`, () => channel)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  return (
    <form aria-label={`Canal ${channel.name}`} className={card} onSubmit={(e) => {
      e.preventDefault()
      if (focusFirstInvalid(e.currentTarget)) return
      void repo.channels.save(c).then(clear)
    }}>
      <div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={discard} /></div>
      <TextInput label="Nome" value={c.name} onChange={(name) => setC({ ...c, name })} />
      <NumberInput label="Comissão (%)" min={0} max={99} value={c.commissionPct} onChange={(commissionPct) => setC({ ...c, commissionPct })} />
      <MoneyInput label="Taxa fixa por venda" min={0} cents={c.fixedFeeCents} onChange={(fixedFeeCents) => setC({ ...c, fixedFeeCents })} />
      <div className="flex items-end gap-2">
        <button className={buttonCls}>Salvar</button>
        {!confirmingRemove && <button type="button" className={secondaryButtonCls} onClick={() => setConfirmingRemove(true)}>Remover</button>}
      </div>
      {confirmingRemove && (
        <RemoveConfirm
          label={`Remover ${channel.name}`}
          question={`Remover o canal ${channel.name}? Orçamentos já enviados não mudam. Nos rascunhos que usam ele, você vai escolher outro.`}
          onCancel={() => setConfirmingRemove(false)}
          onConfirm={() => { discard(); void repo.channels.remove(c.id) }}
        />
      )}
    </form>
  )
}

export function SettingsScreen({ onLogout, changePassword, deleteAccount }: { onLogout?: () => void; changePassword?: (password: string) => Promise<void>; deleteAccount?: () => Promise<void> }) {
  const settings = useLiveQuery(() => repo.settings.get(SETTINGS_ID), [])
  const printers = useLiveQuery(() => repo.printers.list(), []) ?? []
  const channels = useLiveQuery(() => repo.channels.list(), []) ?? []
  const { agents } = useAgents()
  // Vindo de "Adicionar ou editar impressoras" (`#/config?secao=impressoras`): rola até a seção uma vez.
  const scrolledToPrinters = useRef(false)
  const printersRef = (el: HTMLElement | null) => {
    if (!el || scrolledToPrinters.current || hashParam('secao') !== PRINTERS_SECTION) return
    scrolledToPrinters.current = true
    requestAnimationFrame(() => el.scrollIntoView?.({ block: 'start' }))
  }
  if (!settings) return <p>Carregando…</p>

  return (
    <div className="space-y-8 [&>section:not(:first-of-type)]:border-t [&>section:not(:first-of-type)]:border-zinc-300 [&>section:not(:first-of-type)]:pt-8 dark:[&>section:not(:first-of-type)]:border-zinc-700">
      <PageHeader title="Configurações" />
      <section className="space-y-4">
        <SectionTitle>Custos</SectionTitle>
        <CostForm initial={settings} />
      </section>

      <PdfSection initial={settings} />

      <LocationsSection />

      <AgentsSection />

      <section id={PRINTERS_SECTION} ref={printersRef} className="scroll-mt-4 space-y-4">
        <SectionTitle>Impressoras</SectionTitle>
        {printers.map((p) => <PrinterRow key={p.id} printer={p} agents={agents} />)}
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={() => void repo.printers.save(newPrinter(agents.length > 0))}
        >
          <PlusIcon />
          Adicionar impressora
        </button>
      </section>

      <NotificationsSection />

      <section className="space-y-4">
        <SectionTitle>Canais de venda</SectionTitle>
        <p className="text-[12.5px] text-zinc-500">Confira as taxas atuais de cada marketplace: elas mudam com frequência.</p>
        {channels.map((c) => <ChannelRow key={c.id} channel={c} />)}
        <button
          type="button"
          className={secondaryButtonCls}
          onClick={() => void repo.channels.save({ id: newId(), name: 'Novo canal', commissionPct: 0, fixedFeeCents: 0, updatedAt: '', deleted: false })}
        >
          <PlusIcon />
          Adicionar canal
        </button>
      </section>

      {changePassword && <PasswordSection changePassword={changePassword} recovering={window.location.hash.includes('senha=nova')} />}

      {deleteAccount && <DeleteAccountSection deleteAccount={deleteAccount} />}

      {onLogout && <LogoutSection onLogout={onLogout} />}
    </div>
  )
}
