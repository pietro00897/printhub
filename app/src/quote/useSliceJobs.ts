import { useCallback, useEffect, useRef, useState } from 'react'
import { hasCapability, printerSlicer } from '../agents/agentsClient'
import { cancelJob, createSliceJob, createSliceSetJob, watchJob } from '../agents/jobsClient'
import { useOnline } from '../app/useOnline'
import type { Agent, PrinterProfile, SliceResult, SlicerKind } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { checkMissingPresets, checkUnknownPreset, type PresetsIssue } from './slicePresetsCheck'

/** Link do aviso de perfis: abre a Config na impressora, em nova aba. */
export interface BlockerLink {
  label: string
  href: string
  ariaLabel: string
}

export type SliceState =
  | { status: 'sending' }
  | { status: 'queued'; jobId: string; since?: number }
  | { status: 'running'; jobId: string; agentName: string; since: number }
  | { status: 'done'; parsed: ParsedSlice }
  | { status: 'failed'; message: string }

/** Uma peça da mesa: o arquivo e quantas cópias vão juntas. */
export interface SlicePart {
  file: File
  copies: number
}

const SLICER_LABELS: Record<SlicerKind, string> = { orca: 'OrcaSlicer', 'orca-flashforge': 'Orca-Flashforge' }

/** Jobs de fatiamento por chave (id da linha da janela = id do item). Usa os presets salvos da impressora. */
export function useSliceJobs(agents: Agent[], onDone: (key: string, parsed: ParsedSlice) => void) {
  const online = useOnline()
  const [states, setStates] = useState<Record<string, SliceState>>({})
  const watchers = useRef(new Map<string, () => void>())
  const jobIds = useRef(new Map<string, string>())
  /** Chaves em envio e chaves descartadas durante o envio: o job criado depois é cancelado. */
  const sending = useRef(new Set<string>())
  const discarded = useRef(new Set<string>())
  const doneRef = useRef(onDone)
  const agentsRef = useRef(agents)
  useEffect(() => {
    doneRef.current = onDone
    agentsRef.current = agents
  })
  useEffect(() => {
    const open = watchers.current
    return () => {
      open.forEach((unwatch) => unwatch())
      open.clear()
    }
  }, [])

  const set = useCallback((key: string, state: SliceState | null) => {
    setStates(({ [key]: _old, ...rest }) => (state ? { ...rest, [key]: state } : rest))
  }, [])

  /** Primeiro motivo que vale: perfis faltando, internet, agente, perfil inexistente. */
  const diagnose = useCallback(
    (printer: PrinterProfile, multi = false): { reason: string; link: PresetsIssue | null } | null => {
      const missing = checkMissingPresets(printer)
      if (missing) return { reason: missing.message, link: missing }
      if (!online) return { reason: 'Fatiar precisa de internet', link: null }
      const slicer = printerSlicer(printer)
      if (multi && !hasCapability(agents, `slice-multi:${slicer}`) && hasCapability(agents, `slice:${slicer}`)) {
        return { reason: 'Atualize o agente para fatiar a mesa.', link: null }
      }
      if (!hasCapability(agents, `slice:${slicer}`)) return { reason: `Nenhum agente com ${SLICER_LABELS[slicer]} visto nas últimas 24 h`, link: null }
      const unknown = checkUnknownPreset(printer, agents)
      return unknown ? { reason: unknown.message, link: unknown } : null
    },
    [online, agents],
  )

  const blocker = useCallback((printer: PrinterProfile, multi = false): string | null => diagnose(printer, multi)?.reason ?? null, [diagnose])

  /** Link "Escolher/Trocar em Config" (nova aba) só para perfis faltando ou inexistentes. */
  const blockerLink = useCallback(
    (printer: PrinterProfile, multi = false): BlockerLink | null => {
      const link = diagnose(printer, multi)?.link
      return link ? { label: link.linkLabel, href: `#/config?impressora=${encodeURIComponent(printer.id)}`, ariaLabel: link.ariaLabel } : null
    },
    [diagnose],
  )

  const discard = useCallback(
    (key: string) => {
      const id = jobIds.current.get(key)
      if (id) void cancelJob(id).catch(() => {})
      else if (sending.current.has(key)) discarded.current.add(key)
      watchers.current.get(key)?.()
      watchers.current.delete(key)
      jobIds.current.delete(key)
      set(key, null)
    },
    [set],
  )

  const cancel = useCallback((key: string) => {
    const id = jobIds.current.get(key)
    if (id) void cancelJob(id).catch(() => {})
  }, [])

  const start = useCallback(
    async (key: string, input: File | SlicePart[], printer: PrinterProfile) => {
      if (diagnose(printer, Array.isArray(input))) return
      watchers.current.get(key)?.()
      watchers.current.delete(key)
      set(key, { status: 'sending' })
      discarded.current.delete(key)
      sending.current.add(key)
      try {
        const presets = printer.slicePresets ?? {}
        const payload = {
          slicer: printerSlicer(printer),
          machine: presets.machine ?? '',
          process: presets.process ?? '',
          filaments: presets.filament ? [presets.filament] : [],
          plate: 0,
        }
        const job = Array.isArray(input) ? await createSliceSetJob(input, payload) : await createSliceJob(input, payload)
        sending.current.delete(key)
        if (discarded.current.delete(key)) {
          void cancelJob(job.id).catch(() => {})
          return
        }
        jobIds.current.set(key, job.id)
        const since = Date.now()
        set(key, { status: 'queued', jobId: job.id, since })
        watchers.current.set(
          key,
          watchJob(job.id, (j) => {
            if (j.status === 'queued') set(key, { status: 'queued', jobId: j.id, since })
            else if (j.status === 'running') {
              const agentName = agentsRef.current.find((a) => a.id === j.agentId)?.name ?? 'agente'
              set(key, { status: 'running', jobId: j.id, agentName, since: new Date(j.claimedAt ?? j.createdAt).getTime() })
            } else if (j.status === 'done') {
              const result = j.result as SliceResult | null
              if (!result) return set(key, { status: 'failed', message: 'resultado vazio' })
              set(key, { status: 'done', parsed: result.parsed })
              doneRef.current(key, result.parsed)
            } else if (j.status === 'failed') set(key, { status: 'failed', message: j.error ?? 'erro desconhecido' })
            else set(key, null) // cancelado
          }),
        )
      } catch (e) {
        sending.current.delete(key)
        if (discarded.current.delete(key)) return
        set(key, { status: 'failed', message: e instanceof Error ? e.message : String(e) })
      }
    },
    [set, diagnose],
  )

  return { states, blocker, blockerLink, start, cancel, discard }
}
