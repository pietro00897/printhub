import type { Cloud } from '../cloud'
import type { Logger } from '../log'
import type { Sensitivity } from './scorer'

export interface PrinterAiSettings {
  name: string
  enabled: boolean
  sensitivity: Sensitivity
  /** 0 = só avisar */
  autoPauseMin: number
}

export interface NtfySettings {
  server: string
  topic: string
}

export interface AiSettings {
  start(): void
  stop(): void
  refresh(): Promise<void>
  printer(printerId: string): PrinterAiSettings
  /** null quando não há tópico configurado. */
  ntfy(): NtfySettings | null
}

export interface AiSettingsDeps {
  cloud: Pick<Cloud, 'fetchRecords'>
  log: Pick<Logger, 'warn'>
  intervalMs?: number
}

const DEFAULT_SERVER = 'https://ntfy.sh'
const SENSITIVITIES: Sensitivity[] = ['baixa', 'media', 'alta']

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function parsePrinter(id: string, data: unknown): PrinterAiSettings {
  const d = isObj(data) ? data : {}
  const ai = isObj(d.ai) ? d.ai : {}
  const min = ai.autoPauseMin
  return {
    name: typeof d.name === 'string' && d.name.trim() !== '' ? d.name : id,
    enabled: typeof ai.enabled === 'boolean' ? ai.enabled : true,
    sensitivity: SENSITIVITIES.includes(ai.sensitivity as Sensitivity) ? (ai.sensitivity as Sensitivity) : 'media',
    autoPauseMin: typeof min === 'number' && Number.isFinite(min) && min >= 0 ? min : 5,
  }
}

export function createAiSettings(deps: AiSettingsDeps): AiSettings {
  const printers = new Map<string, PrinterAiSettings>()
  let ntfy: NtfySettings | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let warned = false

  async function refresh(): Promise<void> {
    try {
      const [ps, settings] = await Promise.all([deps.cloud.fetchRecords('printers'), deps.cloud.fetchRecords('settings')])
      printers.clear()
      for (const r of ps) printers.set(r.id, parsePrinter(r.id, r.data))
      const s = settings.find((r) => r.id === 'singleton')?.data
      const d = isObj(s) ? s : {}
      const topic = typeof d.ntfyTopic === 'string' ? d.ntfyTopic.trim() : ''
      const server = typeof d.ntfyServer === 'string' && d.ntfyServer.trim() !== '' ? d.ntfyServer.trim() : DEFAULT_SERVER
      ntfy = topic ? { server, topic } : null
      warned = false
    } catch (e) {
      // erro de rede: mantém o último valor
      if (!warned) deps.log.warn(`Configurações da IA: não consegui atualizar (${e instanceof Error ? e.message : String(e)}). Mantendo as últimas.`)
      warned = true
    }
  }

  return {
    refresh,
    start() {
      if (timer) return
      void refresh()
      timer = setInterval(() => void refresh(), deps.intervalMs ?? 60_000)
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
    },
    printer: (id) => printers.get(id) ?? parsePrinter(id, null),
    ntfy: () => ntfy,
  }
}
