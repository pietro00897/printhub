import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { db as defaultDb, type PrintHubDB } from '../../db/db'
import { repos } from '../../db/repo'
import { SEED_SETTINGS, SETTINGS_ID } from '../../db/seeds'
import { OTHER_MODEL, PrinterModelPicker } from '../../printers/PrinterModelPicker'
import { findModel, modelDetails } from '../../printers/printerModels'
import { Modal } from '../../ui/Modal'
import { MoneyInput, NumberInput, TextInput, buttonCls, secondaryButtonCls } from '../../ui/fields'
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
  savePrinterPaid,
} from './onboardingState'

export const ONBOARDING_STEPS = 4
const DEFAULT_HEADER = SEED_SETTINGS.headerName

const helpCls = 'm-0 text-[12.5px] text-zinc-500'

function StepForm({ titleId, step, focusTitle = false, title, intro, onSubmit, onBack, submitLabel = 'Continuar', extra, footerNote, children }: {
  titleId: string
  step: number
  /** Veio de outro passo: o foco vai para o título novo (o botão clicado some). */
  focusTitle?: boolean
  title: string
  intro?: string
  onSubmit: () => Promise<void> | void
  onBack?: () => void
  submitLabel?: string
  /** Segundo botão do rodapé (ex.: "Orçar agora"), que também grava o passo. */
  extra?: { label: string; onClick: () => Promise<void> | void }
  /** Linha curta acima dos botões (ex.: a impressora escolhida, que pode ter ficado fora da tela). */
  footerNote?: ReactNode
  children?: ReactNode
}) {
  const [busy, setBusy] = useState(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (focusTitle) titleRef.current?.focus()
  }, [step, focusTitle])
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
      <div className="border-t border-zinc-300 px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] md:px-6 dark:border-zinc-700">
        {footerNote && <p className="m-0 mb-2 truncate text-[13px] text-zinc-600 dark:text-zinc-400">{footerNote}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onBack && <button type="button" className={secondaryButtonCls} onClick={onBack}>Voltar</button>}
          {extra && (
            <button
              type="button"
              className={secondaryButtonCls}
              disabled={busy}
              onClick={(e) => {
                const form = e.currentTarget.form
                if (form && focusFirstInvalid(form)) return
                setBusy(true)
                void Promise.resolve(extra.onClick()).finally(() => setBusy(false))
              }}
            >
              {extra.label}
            </button>
          )}
          <button className={buttonCls} disabled={busy}>{submitLabel}</button>
        </div>
      </div>
    </form>
  )
}

/**
 * Primeiro uso em 4 passos curtos: impressora (escolhida numa lista, já com o consumo dela), nome no
 * orçamento, custos e o convite para orçar. Quem tem pressa toca "Orçar agora" já no 1º passo.
 * Cada "Continuar" grava o passo (pular no meio guarda o que já foi).
 * `onSkip` fecha sem terminar; `onFinish` fecha e leva ao orçamento.
 */
export function OnboardingWizard({ db = defaultDb, onSkip, onFinish }: { db?: PrintHubDB; onSkip: () => void; onFinish: () => void }) {
  const r = repos(db)
  const settings = useLiveQuery(() => r.settings.get(SETTINGS_ID), [db])
  const printers = useLiveQuery(() => r.printers.list(), [db])
  const filaments = useLiveQuery(() => r.filaments.list(), [db])
  const hasAgent = useHasAgent()
  const titleId = useId()
  const [step, setStepState] = useState(1)
  const [moved, setMoved] = useState(false)
  const setStep = (n: number) => {
    setMoved(true)
    setStepState(n)
  }

  // Rascunho de cada passo: começa vazio e é preenchido com o que já está salvo na 1ª leitura.
  const [name, setName] = useState<string | null>(null)
  const [modelId, setModelId] = useState('')
  const [savedPrinterId, setSavedPrinterId] = useState<string | null>(null)
  const [paidCents, setPaidCents] = useState<number | null>(null)
  const [other, setOther] = useState({ name: '', powerW: 120 })
  const [kgCents, setKgCents] = useState<number | null>(null)
  const [kwhCents, setKwhCents] = useState<number | null>(null)

  const loaded = settings && printers && filaments
  const filament = filaments ? onboardingFilamentTarget(filaments) : undefined
  const model = findModel(modelId)
  const printer = printers ? (printers.find((p) => p.id === savedPrinterId) ?? onboardingPrinterTarget(printers)) : undefined

  /** Grava a impressora do 1º passo. Sem escolha, fica a que já está (a de exemplo). */
  const savePrinter = async () => {
    let saved
    if (model) {
      saved = await savePrinterChoice(db, { name: model.name, powerW: model.powerW, purchaseCents: model.purchaseCents, lifeHours: model.lifeHours, maintenanceCentsPerHour: model.maintenanceCentsPerHour, gramsPerHour: model.gramsPerHour }, hasAgent, savedPrinterId ?? undefined)
    } else if (modelId === OTHER_MODEL) {
      saved = await savePrinterChoice(db, { name: other.name, powerW: other.powerW, purchaseCents: printer?.purchaseCents ?? 200000, lifeHours: 5000, maintenanceCentsPerHour: 20 }, hasAgent, savedPrinterId ?? undefined)
    }
    if (saved) {
      setSavedPrinterId(saved.id)
      setPaidCents(null)
    }
  }

  let body: ReactNode = <p className="px-4 py-6 md:px-6">Carregando…</p>
  if (loaded && step === 1) {
    body = (
      <StepForm
        titleId={titleId}
        step={1}
        focusTitle={moved}
        title="Qual a sua impressora?"
        intro="Escolha na lista e o consumo dela já entra no preço."
        onSubmit={async () => {
          await savePrinter()
          setStep(2)
        }}
        extra={{
          label: 'Orçar agora',
          onClick: async () => {
            await savePrinter()
            onFinish()
          },
        }}
        footerNote={model ? <><strong className="font-semibold text-zinc-900 dark:text-zinc-100">{model.name}</strong> · {model.powerW} W</> : modelId === OTHER_MODEL ? 'Outra impressora' : 'Nenhuma escolhida: fica a de exemplo.'}
      >
        <PrinterModelPicker value={modelId} onChange={setModelId} allowOther sticky />
        {model && <p className={helpCls}>{modelDetails(model)}</p>}
        {modelId === OTHER_MODEL && (
          <div className="grid gap-3">
            <TextInput label="Nome da impressora" value={other.name} onChange={(v) => setOther({ ...other, name: v })} placeholder="Ex.: Ender 3 da oficina" />
            <NumberInput label="Potência média (W)" min={1} value={other.powerW} onChange={(powerW) => setOther({ ...other, powerW })}
              help="Média durante a impressão, não a da fonte. Na dúvida, 120 W." />
          </div>
        )}
      </StepForm>
    )
  } else if (loaded && step === 2) {
    const value = name ?? (settings.headerName === DEFAULT_HEADER ? '' : settings.headerName)
    body = (
      <StepForm
        titleId={titleId}
        step={2}
        focusTitle={moved}
        title="Seu nome no orçamento"
        intro="Aparece no PDF e no WhatsApp. Pode deixar em branco."
        onBack={() => setStep(1)}
        onSubmit={async () => {
          await saveHeaderName(db, value)
          setStep(3)
        }}
      >
        <TextInput label="Nome no orçamento" value={value} onChange={setName} placeholder="Ex.: Ateliê 3D da Ana" help={`Em branco, fica “${DEFAULT_HEADER}”.`} autoCapitalize="words" />
      </StepForm>
    )
  } else if (loaded && step === 3) {
    const paid = paidCents ?? printer?.purchaseCents ?? 0
    const kg = kgCents ?? (filament ? filamentKgCents(filament) : 0)
    const kwh = kwhCents ?? settings.energyCentsPerKwh
    body = (
      <StepForm
        titleId={titleId}
        step={3}
        focusTitle={moved}
        title="Seus custos"
        intro="Já vem com valores comuns. Troque se souber os seus."
        onBack={() => setStep(2)}
        onSubmit={async () => {
          if (printer) await savePrinterPaid(db, printer.id, paid)
          if (filament) await saveFilamentKg(db, kg)
          await saveEnergy(db, kwh)
          setStep(4)
        }}
      >
        {printer && (
          <MoneyInput label="Quanto você pagou na impressora" min={0} cents={paid} onChange={setPaidCents}
            help={`${printer.name}. Entra no desgaste por hora.`} />
        )}
        {filament ? (
          <MoneyInput label="Quanto você paga no kg do filamento?" min={0} cents={kg} onChange={setKgCents}
            help={`Vale para o ${filament.type} ${filament.colorName}. Outros você cadastra no Estoque.`} />
        ) : (
          <p className={helpCls}>O preço de cada filamento fica no Estoque.</p>
        )}
        <MoneyInput label="Quanto custa o kWh?" min={0} cents={kwh} onChange={setKwhCents}
          help="Na conta de luz: o total dividido pelos kWh do mês." />
      </StepForm>
    )
  } else if (loaded) {
    body = (
      <StepForm
        titleId={titleId}
        step={4}
        focusTitle={moved}
        title="Pronto."
        intro="Mande um arquivo fatiado ou digite tempo e gramas para ver o preço."
        onBack={() => setStep(3)}
        submitLabel="Fazer um orçamento"
        onSubmit={onFinish}
      />
    )
  }

  return (
    <Modal labelledBy={titleId} onClose={onSkip} className="md:w-[min(520px,calc(100vw-48px))]">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-300 px-4 py-2 pt-[max(8px,env(safe-area-inset-top))] md:px-6 dark:border-zinc-700">
        <span className="text-[13px] font-semibold [font-stretch:108%]">Configuração inicial</span>
        <button type="button" className="inline-flex min-h-10 items-center rounded-full border border-zinc-300 px-4 text-[14px] font-semibold hover:bg-zinc-900/5 dark:border-zinc-600 dark:hover:bg-white/5" onClick={onSkip}>
          Pular
        </button>
      </div>
      {body}
    </Modal>
  )
}
