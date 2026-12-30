import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { db as defaultDb, type PrintHubDB } from '../../db/db'
import { repos } from '../../db/repo'
import { SEED_SETTINGS, SETTINGS_ID } from '../../db/seeds'
import { formatBRL } from '../../domain/money'
import { MODELS_NOTE, PRINTER_MODELS, findModel } from '../../printers/printerModels'
import { Modal } from '../../ui/Modal'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../../ui/fields'
import { focusFirstInvalid } from '../../ui/formValidity'
import { h2Cls } from '../../ui/layout'
import { useHasAgent } from '../agentModeContext'
import {
  filamentKgCents,
  onboardingFilamentTarget,
  onboardingPrinterTarget,
  saveEnergy,
  saveFilamentKg,
  saveHeaderName,
  savePrinterChoice,
} from './onboardingState'

export const ONBOARDING_STEPS = 4
const OTHER = 'outra'
const DEFAULT_HEADER = SEED_SETTINGS.headerName

const BRANDS = [...new Set(PRINTER_MODELS.map((m) => m.brand))]
const helpCls = 'm-0 text-[12.5px] text-zinc-500'

function StepForm({ titleId, step, title, intro, onSubmit, onBack, submitLabel = 'Continuar', children }: {
  titleId: string
  step: number
  title: string
  intro?: string
  onSubmit: () => Promise<void> | void
  onBack?: () => void
  submitLabel?: string
  children?: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  // Ao trocar de passo, o foco vai para o título novo (o botão clicado some).
  useEffect(() => {
    if (step > 1) titleRef.current?.focus()
  }, [step])
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (focusFirstInvalid(e.currentTarget)) return
    setBusy(true)
    try {
      await onSubmit()
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => void submit(e)}>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-6">
        <p className="m-0 text-[13px] font-medium text-zinc-500">Passo {step} de {ONBOARDING_STEPS}</p>
        <h2 ref={titleRef} id={titleId} tabIndex={-1} className={`m-0 ${h2Cls} text-lg outline-none`}>{title}</h2>
        {intro && <p className="m-0 text-[15px]">{intro}</p>}
        {children}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-300 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] md:px-6 dark:border-zinc-700">
        {onBack && <button type="button" className={secondaryButtonCls} onClick={onBack}>Voltar</button>}
        <button className={buttonCls} disabled={busy}>{submitLabel}</button>
      </div>
    </form>
  )
}

/**
 * Configuração inicial em 4 passos curtos: nome no orçamento, impressora, filamento e energia, e o
 * convite para o primeiro orçamento. Cada "Continuar" grava o passo (pular no meio guarda o que já foi).
 * `onSkip` fecha sem terminar; `onFinish` fecha e leva ao orçamento.
 */
export function OnboardingWizard({ db = defaultDb, onSkip, onFinish }: { db?: PrintHubDB; onSkip: () => void; onFinish: () => void }) {
  const r = repos(db)
  const settings = useLiveQuery(() => r.settings.get(SETTINGS_ID), [db])
  const printers = useLiveQuery(() => r.printers.list(), [db])
  const filaments = useLiveQuery(() => r.filaments.list(), [db])
  const hasAgent = useHasAgent()
  const titleId = useId()
  const [step, setStep] = useState(1)

  // Rascunho de cada passo: começa vazio e é preenchido com o que já está salvo na 1ª leitura.
  const [name, setName] = useState<string | null>(null)
  const [modelId, setModelId] = useState('')
  const [paidCents, setPaidCents] = useState<number | null>(null)
  const [other, setOther] = useState({ name: '', powerW: 120, purchaseCents: 200000 })
  const [kgCents, setKgCents] = useState<number | null>(null)
  const [kwhCents, setKwhCents] = useState<number | null>(null)

  const loaded = settings && printers && filaments
  const filament = filaments ? onboardingFilamentTarget(filaments) : undefined
  const target = printers ? onboardingPrinterTarget(printers) : undefined
  const model = findModel(modelId)

  let body: ReactNode = <p className="px-4 py-6 md:px-6">Carregando…</p>
  if (loaded && step === 1) {
    const value = name ?? (settings.headerName === DEFAULT_HEADER ? '' : settings.headerName)
    body = (
      <StepForm
        titleId={titleId}
        step={1}
        title="Como seu nome ou da sua loja aparece pro cliente?"
        intro="Vai no topo do orçamento em PDF e na mensagem do WhatsApp."
        onSubmit={async () => {
          await saveHeaderName(db, value)
          setStep(2)
        }}
      >
        <TextInput label="Nome no orçamento" value={value} onChange={setName} placeholder="Ex.: Ateliê 3D da Ana" help={`Em branco, fica “${DEFAULT_HEADER}”.`} autoCapitalize="words" />
      </StepForm>
    )
  } else if (loaded && step === 2) {
    const paid = paidCents ?? model?.purchaseCents ?? 0
    body = (
      <StepForm
        titleId={titleId}
        step={2}
        title="Qual a sua impressora?"
        intro={target ? `Ela entra no lugar da ${target.name}.` : 'Ela vai para a sua lista de impressoras.'}
        onBack={() => setStep(1)}
        onSubmit={async () => {
          if (model) {
            await savePrinterChoice(db, { name: model.name, powerW: model.powerW, purchaseCents: paid, lifeHours: model.lifeHours, maintenanceCentsPerHour: model.maintenanceCentsPerHour }, hasAgent)
          } else if (modelId === OTHER) {
            await savePrinterChoice(db, { name: other.name, powerW: other.powerW, purchaseCents: other.purchaseCents, lifeHours: 5000, maintenanceCentsPerHour: 20 }, hasAgent)
          }
          setStep(3)
        }}
      >
        <Field label="Modelo">
          <select className={inputCls} value={modelId} onChange={(e) => { setModelId(e.target.value); setPaidCents(null) }}>
            <option value="">Escolha o modelo</option>
            {BRANDS.map((b) => (
              <optgroup key={b} label={b}>
                {PRINTER_MODELS.filter((m) => m.brand === b).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </optgroup>
            ))}
            <option value={OTHER}>Outra</option>
          </select>
        </Field>
        {model && (
          <>
            <p className={helpCls}>
              Potência média de uns <span className="num">{model.powerW} W</span> e vida útil de <span className="num">{model.lifeHours} h</span>. {MODELS_NOTE}
            </p>
            <MoneyInput label="Quanto você pagou nela" min={0} cents={paid} onChange={setPaidCents} help={`Preço típico: ${formatBRL(model.purchaseCents)}.`} />
          </>
        )}
        {modelId === OTHER && (
          <div className="grid gap-3">
            <TextInput label="Nome da impressora" value={other.name} onChange={(v) => setOther({ ...other, name: v })} placeholder="Ex.: Ender 3 da oficina" />
            <NumberInput label="Potência média (W)" min={1} value={other.powerW} onChange={(powerW) => setOther({ ...other, powerW })}
              help="Média durante a impressão, não a da fonte. Na dúvida, 120 W." />
            <MoneyInput label="Quanto você pagou nela" min={0} cents={other.purchaseCents} onChange={(purchaseCents) => setOther({ ...other, purchaseCents })} />
          </div>
        )}
        {!modelId && <p className={helpCls}>Sem escolher, fica a impressora de exemplo. Dá para trocar depois em Config › Impressoras.</p>}
      </StepForm>
    )
  } else if (loaded && step === 3) {
    const kg = kgCents ?? (filament ? filamentKgCents(filament) : 0)
    const kwh = kwhCents ?? settings.energyCentsPerKwh
    body = (
      <StepForm
        titleId={titleId}
        step={3}
        title="Filamento e energia"
        onBack={() => setStep(2)}
        onSubmit={async () => {
          if (filament) await saveFilamentKg(db, kg)
          await saveEnergy(db, kwh)
          setStep(4)
        }}
      >
        {filament ? (
          <MoneyInput label="Quanto você paga no kg do filamento?" min={0} cents={kg} onChange={setKgCents}
            help={`Vale para o ${filament.type} ${filament.colorName}. Outras cores e tipos você cadastra no Estoque.`} />
        ) : (
          <p className={helpCls}>O preço de cada filamento fica no Estoque, no catálogo.</p>
        )}
        <MoneyInput label="Quanto custa o kWh?" min={0} cents={kwh} onChange={setKwhCents}
          help="Confira na sua conta de luz: o total dividido pelos kWh do mês." />
      </StepForm>
    )
  } else if (loaded) {
    body = (
      <StepForm
        titleId={titleId}
        step={4}
        title="Pronto."
        intro="Suba um arquivo fatiado ou digite tempo e gramas para ver o preço."
        onBack={() => setStep(3)}
        submitLabel="Fazer um orçamento"
        onSubmit={onFinish}
      >
        <p className={helpCls}>Mão de obra, margem, taxa de falha e canais de venda já vêm com valores comuns. Ajuste quando quiser em Config.</p>
      </StepForm>
    )
  }

  return (
    <Modal labelledBy={titleId} onClose={onSkip} className="md:w-[min(520px,calc(100vw-48px))]">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-300 px-4 py-2 pt-[max(8px,env(safe-area-inset-top))] md:px-6 dark:border-zinc-700">
        <span className="text-[13px] font-semibold [font-stretch:108%]">Configuração inicial</span>
        <button type="button" className="inline-flex min-h-11 items-center rounded px-1 text-[14px] font-semibold text-orange-700 hover:underline dark:text-orange-300" onClick={onSkip}>
          Pular
        </button>
      </div>
      {body}
    </Modal>
  )
}
