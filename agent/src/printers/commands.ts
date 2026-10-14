import type { Cloud, JobRow } from '../cloud'
import type { Logger } from '../log'
import type { PrinterDriver } from './driver'
import type { History } from './history'
import { assertIdleForMotion, isAxis, validateAxes, validateJog, validateTemp } from './limits'
import type { Axis, Capability, PrinterStatus } from './types'

export interface CommandPrinter {
  printerId: string
  driver: PrinterDriver
}

export interface CommandLaneDeps {
  cloud: Pick<
    Cloud,
    'claim' | 'heartbeat' | 'finish' | 'fail' | 'release' | 'download' | 'removeFiles' | 'onJobInserted'
  >
  printers: CommandPrinter[]
  history: Pick<History, 'noteStart'>
  log: Pick<Logger, 'info' | 'warn' | 'error'>
  /** Envia o "Enviar teste" do ntfy (job `notify`). Sem ele, ou sem tópico, o job falha. */
  notify?: (title: string, message: string) => Promise<void>
  /** Capabilities extras no claim (ex.: `notify` quando há tópico configurado). */
  extraCaps?: () => string[]
  pollMs?: number
  /** Heartbeat curto: comandos comuns acabam antes, o `print` (upload) pode levar 120 s. */
  heartbeatMs?: number
  maxAgeMs?: number
}

export interface CommandLane {
  start(): void
  stop(): Promise<void>
}

const MAX_AGE_MS = 2 * 60_000
const BACKOFF_START_MS = 5_000
const BACKOFF_MAX_MS = 60_000
const ALL_AXES: Axis[] = ['x', 'y', 'z']

const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

function need(driver: PrinterDriver, cap: Capability, what: string): void {
  if (!driver.capabilities.includes(cap)) throw new Error(`Esta impressora não suporta ${what}.`)
}

function safeName(v: unknown): string {
  if (!isStr(v)) throw new Error('Nome do arquivo ausente no comando de impressão.')
  const base = v.split(/[\\/]/).pop()?.trim() ?? ''
  if (base === '' || base === '.' || base === '..' || base.length > 200) throw new Error('Nome de arquivo inválido.')
  return base
}

export async function executeCommand(
  p: CommandPrinter,
  payload: Record<string, unknown>,
  deps: Pick<CommandLaneDeps, 'cloud' | 'history' | 'log'>,
): Promise<PrinterStatus | null> {
  const { driver } = p
  const action = payload.action
  const fresh = (): Promise<PrinterStatus> => driver.status()

  switch (action) {
    case 'pause':
    case 'resume':
    case 'cancel': {
      need(driver, 'pause', 'pausar, retomar ou cancelar')
      const s = await fresh()
      // o app manda o arquivo que ele viu na tela; se a impressão trocou nesse meio-tempo, não age
      if (isStr(payload.fileName) && s.fileName !== payload.fileName) throw new Error('A impressão mudou; atualize a tela.')
      if (action === 'pause' && s.state !== 'printing') throw new Error('A impressora não está imprimindo.')
      if (action === 'resume' && s.state !== 'paused') throw new Error('A impressora não está pausada.')
      if (action === 'cancel' && s.state !== 'printing' && s.state !== 'paused') throw new Error('Não há impressão para cancelar.')
      await (action === 'pause' ? driver.pause() : action === 'resume' ? driver.resume() : driver.cancel())
      break
    }
    case 'print': {
      need(driver, 'upload', 'receber arquivos')
      const path = payload.path
      if (!isStr(path)) throw new Error('Caminho do arquivo ausente no comando de impressão.')
      const fileName = safeName(payload.fileName)
      let ifs: { toolSlots: number[] } | undefined
      if (payload.ifs !== undefined && payload.ifs !== null) {
        const slots = (payload.ifs as { toolSlots?: unknown }).toolSlots
        if (!Array.isArray(slots) || slots.length === 0 || !slots.every((n) => Number.isInteger(n) && n >= 1 && n <= 4)) {
          throw new Error('Slots da IFS inválidos: use números de 1 a 4.')
        }
        ifs = { toolSlots: slots as number[] }
      }
      const s = await fresh()
      if (s.state !== 'idle' && s.state !== 'finished') throw new Error('A impressora está ocupada.')
      const file = await deps.cloud.download(path)
      await driver.upload(file, fileName, ifs && driver.capabilities.includes('ifs') ? { ifs } : {})
      deps.history.noteStart(p.printerId, {
        fileName,
        projectId: isStr(payload.projectId) ? payload.projectId : null,
        partId: isStr(payload.partId) ? payload.partId : null,
      })
      // só apaga o que o próprio app enviou para esta impressão; a saída do fatiamento fica guardada
      if (payload.cleanup === true) {
        await deps.cloud.removeFiles([path]).catch((e: unknown) => deps.log.warn(`Não consegui apagar a entrada: ${msg(e)}`))
      }
      break
    }
    case 'temp': {
      need(driver, 'temp', 'ajustar a temperatura')
      const target = payload.target as 'nozzle' | 'bed'
      validateTemp(target, payload.value as number)
      await driver.setTemp(target, payload.value as number)
      break
    }
    case 'light': {
      need(driver, 'light', 'controlar a luz')
      if (typeof payload.on !== 'boolean') throw new Error('Valor da luz inválido.')
      await driver.setLight(payload.on)
      break
    }
    case 'home': {
      need(driver, 'home', 'levar os eixos à origem')
      const raw = payload.axes
      if (raw !== undefined && !Array.isArray(raw)) throw new Error('Eixo inválido: use x, y ou z.')
      const axes = (raw as Axis[] | undefined) ?? []
      const all = axes.length === 0
      if (!all) validateAxes(axes)
      const unique = new Set(axes)
      if (!all && unique.size < 3 && !driver.capabilities.includes('homeAxes')) {
        throw new Error('Esta impressora só leva todos os eixos à origem de uma vez (não aceita home por eixo).')
      }
      assertIdleForMotion((await fresh()).state)
      await driver.home(all || unique.size === 3 ? ALL_AXES : [...unique])
      break
    }
    case 'jog': {
      need(driver, 'jog', 'mover os eixos')
      if (!isAxis(payload.axis)) throw new Error('Eixo inválido: use x, y ou z.')
      validateJog(payload.axis, payload.mm as number)
      assertIdleForMotion((await fresh()).state)
      await driver.jog(payload.axis, payload.mm as number)
      break
    }
    default:
      throw new Error('Comando desconhecido.')
  }
  return fresh().catch(() => null)
}

export function createCommandLane(deps: CommandLaneDeps): CommandLane {
  const { cloud, log } = deps
  const pollMs = deps.pollMs ?? 3_000
  const heartbeatMs = deps.heartbeatMs ?? 10_000
  const maxAge = deps.maxAgeMs ?? MAX_AGE_MS
  const byId = new Map(deps.printers.map((p) => [p.printerId, p]))
  const caps = deps.printers.map((p) => `printer:${p.printerId}`)

  let started = false
  let busy = false
  let backoff = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let current: Promise<void> | null = null
  let sub: { unsubscribe(): void } | null = null

  function schedule(ms: number): void {
    if (!started) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void tick(), ms)
  }

  async function handle(job: JobRow): Promise<void> {
    let lost = false
    let beating = false
    const beat = setInterval(() => {
      if (beating) return
      beating = true
      cloud
        .heartbeat(job.id)
        .then((s) => {
          if (s === 'lost') lost = true
        })
        .catch((e: unknown) => log.warn(`Heartbeat do comando falhou: ${msg(e)}`))
        .finally(() => {
          beating = false
        })
    }, heartbeatMs)
    try {
      let outcome: { result: unknown } | null = null
      let error: string | null = null
      try {
        // relógios do servidor nos dois lados: o do agente pode estar adiantado ou atrasado
        const age = Date.parse(job.claimed_at ?? '') - Date.parse(job.created_at)
        if (Number.isFinite(age) && age > maxAge) throw new Error('Comando expirou')
        if (job.kind === 'notify') {
          const p = job.payload
          const title = p?.title
          const message = p?.message
          if (!isStr(title) || !isStr(message) || title.length > 200 || message.length > 1000) throw new Error('Notificação inválida.')
          if (!deps.notify) throw new Error('Notificações não configuradas neste agente.')
          await deps.notify(title, message)
          outcome = { result: { sent: true } }
        } else {
          if (job.kind !== 'printer') throw new Error('Tipo de trabalho não é de impressora.')
          const id = job.requires.startsWith('printer:') ? job.requires.slice('printer:'.length) : ''
          const printer = byId.get(id)
          if (!printer) throw new Error('Impressora não configurada neste agente.')
          const payload = job.payload
          if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Comando inválido.')
          if (payload.printerId !== undefined && payload.printerId !== id) throw new Error('Comando inválido: impressora diferente da fila.')
          outcome = { result: { status: await executeCommand(printer, payload, deps) } }
        }
      } catch (e) {
        error = msg(e)
      }
      if (lost) return
      if (outcome) {
        await cloud.finish(job.id, outcome.result)
        log.info(`Comando ${job.id} concluído.`)
      } else {
        log.warn(`Comando ${job.id} falhou: ${error}`)
        await cloud.fail(job.id, error ?? 'Falha desconhecida')
      }
    } finally {
      clearInterval(beat)
    }
  }

  async function tick(): Promise<void> {
    if (!started || busy) return
    busy = true
    try {
      for (;;) {
        let job: JobRow | null
        try {
          job = await cloud.claim([...caps, ...(deps.extraCaps?.() ?? [])])
          backoff = 0
        } catch (e) {
          backoff = backoff === 0 ? BACKOFF_START_MS : Math.min(backoff * 2, BACKOFF_MAX_MS)
          log.warn(`Comandos: sem conexão com a nuvem: ${msg(e)}`)
          schedule(backoff)
          return
        }
        if (!job) break
        if (!started) {
          await cloud.release(job.id).catch(() => {})
          return
        }
        current = handle(job).catch((e: unknown) => log.error(`Não consegui registrar o resultado do comando ${job.id}: ${msg(e)}`))
        await current
        current = null
      }
      schedule(pollMs)
    } finally {
      busy = false
    }
  }

  return {
    start() {
      if (started || caps.length === 0) return
      started = true
      sub = cloud.onJobInserted((j) => {
        if ((j.kind === 'printer' || j.kind === 'notify') && j.status === 'queued') void tick()
      }, 'agent-printer-jobs')
      void tick()
    },
    async stop() {
      started = false
      if (timer) clearTimeout(timer)
      timer = null
      sub?.unsubscribe()
      sub = null
      if (current) await Promise.race([current, new Promise((r) => setTimeout(r, 2_000))])
    },
  }
}
