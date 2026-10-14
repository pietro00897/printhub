import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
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
  /** false até a primeira carga com sucesso (nuvem ou disco): enquanto isso a IA não monitora nem pausa. */
  known(): boolean
}

/** Persistência local das últimas configurações boas (injetável nos testes). */
export interface SettingsStore {
  read(): string | null
  /** Atômica: grava num temporário e renomeia. */
  write(text: string): void
}

export function createFileStore(file: string): SettingsStore {
  return {
    read() {
      try {
        return readFileSync(file, 'utf8')
      } catch {
        return null
      }
    },
    write(text) {
      mkdirSync(dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      writeFileSync(tmp, text)
      renameSync(tmp, file)
    },
  }
}

export interface AiSettingsDeps {
  cloud: Pick<Cloud, 'fetchRecords'>
  log: Pick<Logger, 'warn'> & Partial<Pick<Logger, 'info'>>
  intervalMs?: number
  /** Onde guardar a última configuração boa (`<baseDir>/ai-settings.json`). */
  store?: SettingsStore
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

function parseNtfy(data: unknown): NtfySettings | null {
  const d = isObj(data) ? data : {}
  const topic = typeof d.ntfyTopic === 'string' ? d.ntfyTopic.trim() : ''
  const server = typeof d.ntfyServer === 'string' && d.ntfyServer.trim() !== '' ? d.ntfyServer.trim() : DEFAULT_SERVER
  return topic ? { server, topic } : null
}

export function createAiSettings(deps: AiSettingsDeps): AiSettings {
  const printers = new Map<string, PrinterAiSettings>()
  let ntfy: NtfySettings | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let warned = false
  let known = false
  let saved = ''

  function snapshot(): string {
    return JSON.stringify({ printers: Object.fromEntries(printers), ntfy })
  }

  /** Disco → memória. Só vale se o arquivo estiver íntegro; senão segue `unknown`. */
  function loadFromDisk(): void {
    const text = deps.store?.read()
    if (!text) return
    try {
      const d: unknown = JSON.parse(text)
      if (!isObj(d) || !isObj(d.printers)) throw new Error('formato inesperado')
      const next = new Map<string, PrinterAiSettings>()
      for (const [id, v] of Object.entries(d.printers)) {
        const o = isObj(v) ? v : {}
        next.set(id, parsePrinter(id, { name: o.name, ai: { enabled: o.enabled, sensitivity: o.sensitivity, autoPauseMin: o.autoPauseMin } }))
      }
      const n = isObj(d.ntfy) ? d.ntfy : null
      const topic = n && typeof n.topic === 'string' ? n.topic.trim() : ''
      const server = n && typeof n.server === 'string' && n.server.trim() !== '' ? n.server.trim() : DEFAULT_SERVER
      printers.clear()
      for (const [id, v] of next) printers.set(id, v)
      ntfy = topic ? { server, topic } : null
      known = true
      saved = snapshot()
      deps.log.info?.('Configurações da IA: usando as últimas salvas no disco até a nuvem responder.')
    } catch (e) {
      deps.log.warn(`Configurações da IA: arquivo salvo ilegível (${e instanceof Error ? e.message : String(e)}). Ignorando.`)
    }
  }

  function persist(): void {
    if (!deps.store) return
    const text = snapshot()
    if (text === saved) return
    try {
      deps.store.write(text)
      saved = text
    } catch (e) {
      deps.log.warn(`Configurações da IA: não consegui salvar no disco (${e instanceof Error ? e.message : String(e)}).`)
    }
  }

  async function refresh(): Promise<void> {
    try {
      const [ps, settings] = await Promise.all([deps.cloud.fetchRecords('printers'), deps.cloud.fetchRecords('settings')])
      printers.clear()
      for (const r of ps) printers.set(r.id, parsePrinter(r.id, r.data))
      ntfy = parseNtfy(settings.find((r) => r.id === 'singleton')?.data)
      known = true
      warned = false
      persist()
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
      if (!known) loadFromDisk()
      void refresh()
      timer = setInterval(() => void refresh(), deps.intervalMs ?? 60_000)
    },
    stop() {
      if (timer) clearInterval(timer)
      timer = null
    },
    printer: (id) => printers.get(id) ?? parsePrinter(id, null),
    ntfy: () => ntfy,
    known: () => known,
  }
}
