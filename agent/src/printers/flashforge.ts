import { installDomShim } from '../domShim'
import { parseSlicedFile } from '../../../app/src/parser/parseSlicedFile'
import type { PrinterDriver } from './driver'
import { assertIdleForMotion, validateAxes, validateJog, validateTemp } from './limits'
import type { Axis, Capability, FetchFn, FilamentGrams, PrintOptions, PrinterState, PrinterStatus } from './types'

/**
 * Driver da Flashforge AD5X (firmware original, modo LAN, HTTP 8898).
 * Referências em `__fixtures__/README.md`. O YAML `endpoints_ad5x_1.2.1.yaml` cobre /detail, /control
 * (jobCtl, moveCtrl, homingCtrl), /printGcode e /uploadGcode; os comandos de luz e temperatura
 * (`lightControl_cmd`, `temperatureCtl_cmd`) estão só listados no YAML e vêm da wiki do mesmo repositório (HTTP-REST-API).
 */
export interface FlashforgeOptions {
  host: string
  serialNumber: string
  checkCode: string
  fetch?: FetchFn
  timeoutMs?: number
  uploadTimeoutMs?: number
  snapshotTimeoutMs?: number
}

const OFFLINE = 'Impressora sem resposta.'
const MAX_NOZZLE_C = 265 // wiki: temperatureCtl_cmd rightNozzle 0-265
const MAX_BED_C = 100 // wiki: temperatureCtl_cmd platform 0-100
const MAX_FRAME_BYTES = 2 * 1024 * 1024

function baseUrl(host: string): string {
  let h = host.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//i.test(h)) h = `http://${h}`
  // porta padrão da API HTTP quando o host não traz uma
  return /:\d+$/.test(h) ? h : `${h}:8898`
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

function mapState(s: unknown): PrinterState {
  switch (s) {
    case 'ready':
    case 'busy': // ex.: homing
    case 'cancel':
    case 'canceling':
      return 'idle'
    case 'pause':
      return 'paused'
    case 'completed':
      return 'finished'
    case 'error':
      return 'error'
    default:
      // printing, heating, pausing, calibrate_doing, downloading, sending, unzipping, cloud_slicing e desconhecidos:
      // a wiki manda tratar como ocupada, então bloqueia movimento e novos envios.
      return 'printing'
  }
}

async function gramsOf(file: Buffer, name: string): Promise<{ grams: FilamentGrams[] | null; materials: { tool?: number; type?: string; colorHex?: string }[] }> {
  try {
    installDomShim()
    const parsed = await parseSlicedFile(new File([new Uint8Array(file)], name))
    const grams: FilamentGrams[] = []
    parsed.materials.forEach((m, i) => {
      // `tool` é o índice original no arquivo (o parser descarta as ferramentas com 0 g)
      if (typeof m.grams === 'number' && m.grams > 0) grams.push({ tool: m.tool ?? i, grams: m.grams })
    })
    return { grams: grams.length > 0 ? grams : null, materials: parsed.materials }
  } catch {
    return { grams: null, materials: [] }
  }
}

export function createFlashforgeDriver(opts: FlashforgeOptions): PrinterDriver {
  const doFetch: FetchFn = opts.fetch ?? fetch
  const base = baseUrl(opts.host)
  const timeoutMs = opts.timeoutMs ?? 10_000
  const uploadTimeoutMs = opts.uploadTimeoutMs ?? 120_000
  const snapshotTimeoutMs = opts.snapshotTimeoutMs ?? 5_000
  const auth = { serialNumber: opts.serialNumber, checkCode: opts.checkCode }
  let streamUrl: string | null = null
  const gramsCache = new Map<string, FilamentGrams[]>()

  const capabilities: Capability[] = ['pause', 'upload', 'temp', 'light', 'jog', 'home', 'camera', 'ifs']

  async function send(path: string, init: RequestInit, ms: number): Promise<any> {
    let res: Response
    try {
      res = await doFetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(ms) })
    } catch {
      throw new Error(OFFLINE)
    }
    if (!res.ok) throw new Error(`A impressora recusou o comando (HTTP ${res.status}).`)
    let body: any
    try {
      body = await res.json()
    } catch {
      throw new Error('Resposta inválida da impressora.')
    }
    if (body?.code !== 0) {
      const msg = typeof body?.message === 'string' && body.message ? body.message : `código ${String(body?.code)}`
      throw new Error(`A impressora recusou o comando: ${msg}`)
    }
    return body
  }

  const postJson = (path: string, extra: Record<string, unknown> = {}, ms = timeoutMs) =>
    send(
      path,
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...auth, ...extra }) },
      ms,
    )

  const control = (cmd: string, args?: Record<string, unknown>) =>
    postJson('/control', { payload: args === undefined ? { cmd } : { cmd, args } }).then(() => undefined)

  async function detail(): Promise<any> {
    const body = await postJson('/detail')
    return body.detail ?? {}
  }

  async function motionGuard(): Promise<void> {
    assertIdleForMotion((await driver.status()).state)
  }

  const driver: PrinterDriver = {
    capabilities,

    async status(): Promise<PrinterStatus> {
      const d = await detail()
      const state = mapState(d.status)
      const active = state === 'printing' || state === 'paused'
      const progress = Math.min(1, Math.max(0, num(d.printProgress) ?? 0))
      streamUrl = str(d.cameraStreamUrl)
      return {
        state,
        progress: state === 'finished' ? 1 : progress,
        fileName: str(d.printFileName),
        elapsedS: num(d.printDuration),
        // estimatedTime já é o tempo restante (wiki, "Print Time Fields")
        remainingS: active ? num(d.estimatedTime) : null,
        nozzle: num(d.rightTemp),
        nozzleTarget: num(d.rightTargetTemp),
        bed: num(d.platTemp),
        bedTarget: num(d.platTargetTemp),
        light: d.lightStatus === 'open' ? true : d.lightStatus === 'close' ? false : null,
        message: state === 'error' ? (str(d.errorCode) ?? 'Erro na impressora.') : null,
      }
    },

    async snapshot(): Promise<Buffer | null> {
      if (!streamUrl) {
        try {
          streamUrl = str((await detail()).cameraStreamUrl)
        } catch {
          return null
        }
      }
      if (!streamUrl) return null
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), snapshotTimeoutMs)
      try {
        const res = await doFetch(streamUrl, { signal: ctl.signal })
        if (!res.ok || !res.body) return null
        const reader = res.body.getReader()
        let buf = Buffer.alloc(0)
        for (;;) {
          const { done, value } = await reader.read()
          if (value) buf = Buffer.concat([buf, value])
          const start = buf.indexOf(Buffer.from([0xff, 0xd8]))
          if (start >= 0) {
            const end = buf.indexOf(Buffer.from([0xff, 0xd9]), start + 2)
            if (end >= 0) {
              void reader.cancel().catch(() => {})
              return Buffer.from(buf.subarray(start, end + 2))
            }
          }
          if (done || buf.length > MAX_FRAME_BYTES) return null
        }
      } catch {
        return null
      } finally {
        clearTimeout(timer)
        ctl.abort()
      }
    },

    // A API não traz o jobID da impressão atual; a wiki diz que ele é "tipicamente vazio".
    pause: () => control('jobCtl_cmd', { jobID: '', action: 'pause' }),
    resume: () => control('jobCtl_cmd', { jobID: '', action: 'continue' }),
    cancel: () => control('jobCtl_cmd', { jobID: '', action: 'cancel' }),

    async upload(file: Buffer, name: string, popts: PrintOptions): Promise<void> {
      const { grams, materials } = await gramsOf(file, name)
      const slots = popts.ifs?.toolSlots ?? []
      const useIfs = slots.length > 0
      let mappings: unknown[] = []
      if (useIfs) {
        if (slots.length > 4 || slots.some((s) => !Number.isInteger(s) || s < 1 || s > 4)) {
          throw new Error('Slot da IFS inválido: use de 1 a 4.')
        }
        let slotColors: Record<number, string> = {}
        try {
          const infos: any[] = (await detail()).matlStationInfo?.slotInfos ?? []
          slotColors = Object.fromEntries(
            infos.filter((i) => typeof i?.slotId === 'number' && str(i.materialColor)).map((i) => [i.slotId, i.materialColor]),
          )
        } catch {
          // sem a cor do slot, usa a do G-code
        }
        // uma entrada por ferramenta usada, com o índice ORIGINAL da ferramenta no G-code
        // (sem info do arquivo, vale a posição em `toolSlots`)
        const used = materials.length > 0 ? materials.map((m, i) => ({ m, toolId: m.tool ?? i })) : slots.map((_, toolId) => ({ m: undefined, toolId }))
        mappings = used.map(({ m, toolId }) => {
          const slotId = slots[toolId]
          if (slotId === undefined) throw new Error(`Falta o slot da IFS para a ferramenta ${toolId + 1}.`)
          const toolColor = m?.colorHex ?? '#FFFFFF'
          return {
            toolId,
            slotId,
            materialName: m?.type ?? 'PLA',
            toolMaterialColor: toolColor,
            slotMaterialColor: slotColors[slotId] ?? toolColor,
          }
        })
      }
      const form = new FormData()
      form.append('gcodeFile', new Blob([new Uint8Array(file)]), name)
      await send(
        '/uploadGcode',
        {
          method: 'POST',
          headers: {
            serialNumber: auth.serialNumber,
            checkCode: auth.checkCode,
            fileSize: String(file.length),
            printNow: 'true',
            levelingBeforePrint: 'false',
            flowCalibration: 'false',
            firstLayerInspection: 'false',
            timeLapseVideo: 'false',
            useMatlStation: String(useIfs),
            gcodeToolCnt: String(mappings.length),
            materialMappings: Buffer.from(JSON.stringify(mappings)).toString('base64'),
          },
          body: form,
        },
        uploadTimeoutMs,
      )
      if (grams) gramsCache.set(name, grams)
    },

    async setTemp(target, celsius): Promise<void> {
      validateTemp(target, celsius)
      const max = target === 'nozzle' ? MAX_NOZZLE_C : MAX_BED_C
      if (celsius > max) {
        throw new Error(`Temperatura fora do limite: ${target === 'nozzle' ? 'o bico' : 'a mesa'} da AD5X aceita de 0 a ${max} °C.`)
      }
      await control('temperatureCtl_cmd', target === 'nozzle' ? { rightNozzle: celsius } : { platform: celsius })
    },

    setLight: (on) => control('lightControl_cmd', { status: on ? 'open' : 'close' }),

    // O comando HTTP leva todos os eixos ao home (AD5X.md, homingCtrl_cmd); não há home por eixo.
    async home(axes: Axis[]): Promise<void> {
      validateAxes(axes)
      await motionGuard()
      await control('homingCtrl_cmd')
    },

    async jog(axis, mm): Promise<void> {
      validateJog(axis, mm)
      await motionGuard()
      await control('moveCtrl_cmd', { axis, delta: mm })
    },

    cameraStreamUrl: () => streamUrl,

    // A impressora não expõe os metadados do arquivo enviado por outro meio: usa o cache do upload.
    async fileGrams(fileName): Promise<FilamentGrams[] | null> {
      return gramsCache.get(fileName) ?? null
    },
  }
  return driver
}
