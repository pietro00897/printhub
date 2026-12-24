import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { isOnline } from '../agents/agentsClient'
import { uploadJobFile } from '../agents/jobsClient'
import { useAgents } from '../agents/useAgents'
import { useJob } from '../agents/useJob'
import { useSync } from '../app/syncContext'
import { friendlyError } from '../cloud/friendlyError'
import { repo } from '../db/repo'
import { getLocalFile } from '../files/fileStore'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { effectiveState } from './effectiveState'
import { markPrinting } from './printActions'
import { agentPrinter, sendCommand } from './printersClient'
import { agentsUnavailable } from './agentsUnavailable'
import { useNow } from './useNow'
import { usePrinterStatus } from './usePrinterStatus'

export interface PrintSource {
  /** Arquivo já no `job-files` (saída do fatiamento). */
  jobFilesPath?: string
  /** Arquivo anexado neste aparelho (id do `localFiles`). */
  localFileId?: string
}

export function PrintToDialog(props: {
  source: PrintSource
  fileName: string
  /** Maior índice de ferramenta usado + 1 (tamanho do mapeamento de slots). */
  toolCount: number
  /** Índices originais das ferramentas usadas; sem isso, todas de 0 a toolCount - 1. */
  tools?: number[]
  projectId?: string
  partId?: string
  onClose: () => void
}) {
  const { source, fileName, toolCount, projectId, partId, onClose } = props
  const tools = props.tools ?? Array.from({ length: toolCount }, (_, i) => i)
  const agentsState = useAgents()
  const { agents } = agentsState
  const unavailable = agentsUnavailable(agentsState)
  const { statuses } = usePrinterStatus()
  const now = useNow()
  const { requestSync } = useSync()
  const profiles = useLiveQuery(() => repo.printers.list(), [])
  const [choice, setChoice] = useState<string | null>(null)
  const [slotChoice, setSlotChoice] = useState<Record<number, number>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const job = useJob(jobId)
  const marked = useRef<string | null>(null)

  const eligible = (profiles ?? []).filter((p) => {
    const ap = agentPrinter(agents, p.id)
    const effective = effectiveState(statuses.get(p.id), now)
    const listedOnline = agents.some((a) => !a.paused && isOnline(a) && (a.printers ?? []).some((x) => x.printerId === p.id))
    return !!ap && ap.capabilities.includes('upload') && listedOnline && (effective === 'idle' || effective === 'finished')
  })
  const selected = eligible.find((p) => p.id === choice) ?? eligible[0]
  const selectedCaps = selected ? (agentPrinter(agents, selected.id)?.capabilities ?? []) : []
  const needSlots = selectedCaps.includes('ifs') && toolCount > 1
  const slotOf = (i: number) => slotChoice[i] ?? (i % 4) + 1

  useEffect(() => {
    if (job?.status !== 'done' || !projectId || marked.current === job.id) return
    marked.current = job.id
    void repo.projects.update(projectId, (cur) => markPrinting(cur, partId)).then(() => requestSync())
  }, [job, projectId, partId, requestSync])

  async function confirm() {
    if (!selected || busy) return
    setBusy(true)
    setError(null)
    try {
      let path = source.jobFilesPath
      // só o arquivo que este diálogo enviou ao job-files pode ser apagado pelo agente; a saída do fatiamento fica
      let cleanup = false
      if (!path) {
        const stored = source.localFileId ? await getLocalFile(source.localFileId) : undefined
        if (!stored) throw new Error('Arquivo não encontrado neste aparelho.')
        path = (await uploadJobFile(new Blob([stored.data]), fileName)).path
        cleanup = true
      }
      const ifs = needSlots ? { toolSlots: Array.from({ length: toolCount }, (_, i) => slotOf(i)) } : undefined
      const id = await sendCommand(selected.id, {
        action: 'print',
        path,
        fileName,
        ...(projectId ? { projectId } : {}),
        ...(partId ? { partId } : {}),
        ...(ifs ? { ifs } : {}),
        ...(cleanup ? { cleanup: true } : {}),
      })
      setJobId(id)
    } catch (e) {
      setError(friendlyError(e, { fallback: 'Não consegui enviar o arquivo para a impressora. Tente de novo.' }))
    } finally {
      setBusy(false)
    }
  }

  const sent = jobId !== null
  return (
    <div role="dialog" aria-label="Imprimir em…" className="space-y-3 rounded-xl border border-orange-600 bg-white p-4 dark:border-orange-300 dark:bg-zinc-900">
      <h3 className="font-[650]">Imprimir em…</h3>
      <p className="truncate text-sm text-zinc-500">{fileName}</p>
      {profiles === undefined ? (
        <p>Carregando…</p>
      ) : eligible.length === 0 ? (
        <p role="status" className="text-sm text-amber-900 dark:text-amber-200">{unavailable ?? 'Nenhuma impressora online e livre com envio de arquivos.'}</p>
      ) : (
        <>
          <label className="block space-y-1">
            <span className="text-sm text-zinc-500">Impressora</span>
            <select className={inputCls} aria-label="Impressora" disabled={sent} value={selected?.id ?? ''} onChange={(e) => setChoice(e.target.value)}>
              {eligible.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {needSlots &&
            tools.map((i) => (
              <label key={i} className="block space-y-1">
                <span className="text-sm text-zinc-500">Slot da ferramenta {i + 1}</span>
                <select
                  className={inputCls}
                  aria-label={`Slot da ferramenta ${i + 1}`}
                  disabled={sent}
                  value={slotOf(i)}
                  onChange={(e) => setSlotChoice({ ...slotChoice, [i]: Number(e.target.value) })}
                >
                  {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            ))}
        </>
      )}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {sent && (!job || job.status === 'queued' || job.status === 'running') && <p role="status" className="text-sm text-zinc-500">Enviando para a impressora…</p>}
      {job?.status === 'done' && <p role="status" className="text-sm text-green-800 dark:text-green-300">Impressão iniciada.</p>}
      {(job?.status === 'failed' || job?.status === 'cancelled') && (
        <p role="alert" className="text-sm text-danger">Falhou{job.error ? `: ${friendlyError(job.error, { fallback: 'a impressora recusou o arquivo.' })}` : job.status === 'cancelled' ? ' (cancelado).' : ''}</p>
      )}
      <div className="flex gap-2">
        {!sent && <button type="button" className={buttonCls} disabled={!selected || busy} onClick={() => void confirm()}>Imprimir</button>}
        <button type="button" className={secondaryButtonCls} onClick={onClose}>{sent ? 'Fechar' : 'Cancelar'}</button>
      </div>
    </div>
  )
}
