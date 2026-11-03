import { useEffect, useRef, useState } from 'react'
import { hasCapability, isOnline, presetOptions, printerSlicer } from '../agents/agentsClient'
import { cancelJob, createSliceJob, downloadUrl } from '../agents/jobsClient'
import { useAgents } from '../agents/useAgents'
import { useJob } from '../agents/useJob'
import { useOnline } from '../app/useOnline'
import { printTools } from '../printers/printActions'
import { PrintToDialog } from '../printers/PrintToDialog'
import { openExternal } from '../platform/openExternal'
import type { Agent, PrinterProfile, SlicePresets, SliceResult, SlicerKind } from '../domain/types'
import { checkUnknownPreset } from '../quote/slicePresetsCheck'
import { buttonCls, Field, inputCls, secondaryButtonCls, TextInput } from '../ui/fields'

const SLICER_LABELS: Record<SlicerKind, string> = { orca: 'OrcaSlicer', 'orca-flashforge': 'Orca-Flashforge' }
const PRESET_LABELS: Record<keyof SlicePresets, string> = { machine: 'Perfil de máquina', process: 'Perfil de processo', filament: 'Perfil de filamento' }
const PRESET_KEYS: (keyof SlicePresets)[] = ['machine', 'process', 'filament']

function PresetField({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  if (options.length === 0) return <TextInput label={label} value={value} onChange={onChange} />
  const list = value && !options.includes(value) ? [value, ...options] : options
  return (
    <Field label={label}>
      <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        {!value && <option value="">Escolher…</option>}
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </Field>
  )
}

function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function useTicking(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

export function SlicePanel({ file, printer, agents, onResult, onAttachOutput, printContext }: {
  file: File
  printer: PrinterProfile
  agents: Agent[]
  onResult: (result: SliceResult) => void
  /** Só na peça do projeto: recebe o G-code baixado para entrar no fluxo de anexos. */
  onAttachOutput?: (file: File) => Promise<void>
  /** Na peça do projeto: o envio para a impressora marca a peça como Imprimindo. */
  printContext?: { projectId: string; partId: string }
}) {
  const online = useOnline()
  const slicer = printerSlicer(printer)
  const onlineAgents = agents.filter((a) => isOnline(a))
  const [overrides, setOverrides] = useState<SlicePresets>({})
  const value = (k: keyof SlicePresets) => overrides[k] ?? printer.slicePresets?.[k] ?? ''
  const [jobId, setJobId] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [outputUrl, setOutputUrl] = useState<string | null>(null)
  const [attaching, setAttaching] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [attachError, setAttachError] = useState<string | null>(null)
  const job = useJob(jobId)
  const delivered = useRef<string | null>(null)
  const running = job?.status === 'running'
  const now = useTicking(running)

  const result = job?.status === 'done' ? (job.result as SliceResult | null) : null
  useEffect(() => {
    if (!job || !result || delivered.current === job.id) return
    delivered.current = job.id
    onResult(result)
  }, [job, result, onResult])

  const capable = hasCapability(agents, `slice:${slicer}`)
  const noMachine = !value('machine').trim()
  const noProcess = !value('process').trim()
  // Mesma ordem do fluxo do orçamento: perfis da tela, internet, agente, perfil inexistente.
  const screenPrinter: PrinterProfile = { ...printer, slicePresets: { machine: value('machine'), process: value('process'), filament: value('filament') } }
  const blocker =
    noMachine || noProcess
      ? `Escolha ${noMachine && noProcess ? 'os perfis de máquina e processo' : noMachine ? 'o perfil de máquina' : 'o perfil de processo'} acima`
      : !online
        ? 'Fatiar precisa de internet'
        : !capable
          ? `Nenhum agente com ${SLICER_LABELS[slicer]} visto nas últimas 24 h`
          : (checkUnknownPreset(screenPrinter, agents)?.message ?? null)
  const active = sending || job?.status === 'queued' || job?.status === 'running'

  async function start() {
    setSending(true)
    setSendError(null)
    setJobId(null)
    setOutputUrl(null)
    setPrinting(false)
    try {
      const created = await createSliceJob(file, {
        slicer,
        machine: value('machine'),
        process: value('process'),
        filaments: value('filament') ? [value('filament')] : [],
        plate: 0,
      })
      setJobId(created.id)
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e))
    } finally {
      setSending(false)
    }
  }

  async function getOutputUrl(): Promise<string> {
    if (!result) throw new Error('Sem resultado')
    return outputUrl ?? (await downloadUrl(result.outputPath))
  }

  async function onDownload() {
    setAttachError(null)
    try {
      const url = await getOutputUrl()
      setOutputUrl(url)
      // Abre no navegador do sistema (Tauri/Capacitor não tratam window.open)
      await openExternal(url)
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : String(e))
    }
  }

  async function onAttach() {
    if (!result || !onAttachOutput) return
    setAttaching(true)
    setAttachError(null)
    try {
      const res = await fetch(await getOutputUrl())
      if (!res.ok) throw new Error('Não consegui baixar o G-code.')
      await onAttachOutput(new File([await res.blob()], result.outputName))
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : String(e))
    } finally {
      setAttaching(false)
    }
  }

  const agentName = agents.find((a) => a.id === job?.agentId)?.name ?? 'agente'
  const failedMsg = sendError ?? (job?.status === 'failed' ? job.error ?? 'erro desconhecido' : null)
  const log = (job?.result as SliceResult | null)?.log

  let status: string | null = null
  if (sending) status = 'Enviando…'
  else if (job?.status === 'queued') status = 'Na fila (aguardando agente)'
  else if (job?.status === 'running') status = `Fatiando no ${agentName}… ${formatElapsed(now - new Date(job.claimedAt ?? job.createdAt).getTime())}`
  else if (job?.status === 'done') status = 'Pronto'
  else if (job?.status === 'cancelled') status = 'Cancelado'

  return (
    <section aria-label="Fatiar no agente" className="space-y-3 rounded-xl border border-zinc-300 p-4 dark:border-zinc-700">
      <h3 className="font-semibold">Fatiar no agente</h3>
      <p className="text-sm text-zinc-500">{file.name} · {SLICER_LABELS[slicer]} ({printer.name})</p>
      <div className="grid gap-3 md:grid-cols-3">
        {PRESET_KEYS.map((k) => (
          <PresetField
            key={k}
            label={PRESET_LABELS[k]}
            value={value(k)}
            options={presetOptions(onlineAgents, slicer, k)}
            onChange={(v) => setOverrides((o) => ({ ...o, [k]: v }))}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={buttonCls} disabled={!!blocker || active} onClick={() => void start()}>Fatiar</button>
        {active && job && (
          <button type="button" className={secondaryButtonCls} onClick={() => void cancelJob(job.id)}>Cancelar</button>
        )}
        {blocker && <span role="status" className="text-sm text-amber-700">{blocker}</span>}
      </div>
      {status && <p role="status" className="text-sm">{status}</p>}
      {failedMsg && (
        <div role="alert" className="space-y-2 text-sm text-red-600">
          <p>Falhou: {failedMsg}</p>
          <div className="flex gap-2">
            <button type="button" className={secondaryButtonCls} onClick={() => setShowLog((s) => !s)}>Ver log</button>
            <button type="button" className={secondaryButtonCls} disabled={!!blocker || sending} onClick={() => void start()}>Tentar de novo</button>
          </div>
          {showLog && <pre className="overflow-x-auto rounded bg-zinc-100 p-2 text-xs text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">{(log?.length ? log.join('\n') : failedMsg)}</pre>}
        </div>
      )}
      {job?.status === 'cancelled' && (
        <button type="button" className={secondaryButtonCls} disabled={!!blocker} onClick={() => void start()}>Tentar de novo</button>
      )}
      {result && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={secondaryButtonCls} onClick={() => void onDownload()}>Baixar G-code</button>
          <button type="button" className={secondaryButtonCls} onClick={() => setPrinting(true)}>Imprimir em…</button>
          {onAttachOutput && (
            <button type="button" className={secondaryButtonCls} disabled={attaching} onClick={() => void onAttach()}>Anexar G-code ao projeto</button>
          )}
        </div>
      )}
      {result && printing && (
        <PrintToDialog
          source={{ jobFilesPath: result.outputPath }}
          fileName={result.outputName}
          toolCount={printTools(result.parsed.materials).toolCount}
          tools={printTools(result.parsed.materials).tools}
          projectId={printContext?.projectId}
          partId={printContext?.partId}
          onClose={() => setPrinting(false)}
        />
      )}
      {attachError && <p role="alert" className="text-sm text-red-600">{attachError}</p>}
    </section>
  )
}

/** SlicePanel ligado à lista de agentes (polling). */
export function ConnectedSlicePanel(props: Omit<Parameters<typeof SlicePanel>[0], 'agents'>) {
  const { agents } = useAgents()
  return <SlicePanel {...props} agents={agents} />
}
