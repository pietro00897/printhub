import type { PrinterDriver } from './driver'
import { assertIdleForMotion, validateAxes, validateJog, validateTemp } from './limits'
import type { Axis, Capability, FetchFn, FilamentGrams, PrinterState, PrinterStatus } from './types'

export interface MoonrakerOptions {
  host: string
  apiKey?: string | null
  camera?: { snapshotUrl?: string | null; streamUrl?: string | null } | null
  /** G-code de luz; sem isto a capability `light` fica desligada. */
  lightGcode?: { on: string; off: string } | null
  fetch?: FetchFn
  timeoutMs?: number
}

const QUERY = 'print_stats&virtual_sdcard&extruder&heater_bed&display_status&webhooks'
const OFFLINE = 'Impressora sem resposta.'

interface Webcam {
  snapshot_url?: string
  stream_url?: string
}

export function baseUrl(host: string): string {
  const h = host.trim().replace(/\/+$/, '')
  return /^https?:\/\//i.test(h) ? h : `http://${h}`
}

function mapState(s: unknown): PrinterState {
  switch (s) {
    case 'printing':
      return 'printing'
    case 'paused':
      return 'paused'
    case 'complete':
      return 'finished'
    case 'error':
      return 'error'
    default:
      return 'idle' // standby, cancelled
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

export function createMoonrakerDriver(opts: MoonrakerOptions): PrinterDriver {
  const doFetch: FetchFn = opts.fetch ?? fetch
  const base = baseUrl(opts.host)
  const timeoutMs = opts.timeoutMs ?? 10_000
  const light = opts.lightGcode ?? null
  // caminho relativo na configuração vale para o host atual (sem host ainda, fica sem URL); URL absoluta vai como veio
  let streamUrl: string | null = null
  if (opts.camera?.streamUrl && /^[a-z][a-z0-9+.-]*:\/\//i.test(opts.camera.streamUrl)) {
    streamUrl = opts.camera.streamUrl
  } else if (opts.camera?.streamUrl) {
    try {
      streamUrl = resolveUrl(opts.camera.streamUrl)
    } catch {
      streamUrl = null
    }
  }
  let webcamsTried = false

  const capabilities: Capability[] = ['pause', 'upload', 'temp', 'home', 'homeAxes', 'jog', 'camera']
  if (light) capabilities.push('light')

  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    if (opts.apiKey) headers.set('X-Api-Key', opts.apiKey)
    let res: Response
    try {
      res = await doFetch(`${base}${path}`, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) })
    } catch {
      throw new Error(OFFLINE)
    }
    if (!res.ok) throw new Error(`A impressora recusou o comando (HTTP ${res.status}).`)
    return res
  }

  async function json(path: string, init?: RequestInit): Promise<any> {
    const res = await request(path, init)
    try {
      return await res.json()
    } catch {
      throw new Error('Resposta inválida da impressora.')
    }
  }

  const post = (path: string) => request(path, { method: 'POST' }).then(() => undefined)

  async function gcode(script: string): Promise<void> {
    await request('/printer/gcode/script', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ script }),
    })
  }

  function resolveUrl(u: string): string {
    return new URL(u, `${base}/`).toString()
  }

  async function firstWebcam(): Promise<Webcam | null> {
    webcamsTried = true
    try {
      const body = await json('/server/webcams/list')
      const list: Webcam[] = Array.isArray(body?.result?.webcams) ? body.result.webcams : []
      const cam = list.find((c) => typeof c.snapshot_url === 'string' && c.snapshot_url !== '') ?? null
      if (cam?.stream_url && !streamUrl) streamUrl = resolveUrl(cam.stream_url)
      return cam
    } catch {
      return null
    }
  }

  async function motionGuard(): Promise<void> {
    assertIdleForMotion((await driver.status()).state)
  }

  const driver: PrinterDriver = {
    capabilities,

    async status(): Promise<PrinterStatus> {
      const body = await json(`/printer/objects/query?${QUERY}`)
      if (!streamUrl && !webcamsTried) await firstWebcam()
      const s = body?.result?.status ?? {}
      const ps = s.print_stats ?? {}
      const webhooks = s.webhooks ?? {}
      const progress = Math.min(1, Math.max(0, num(s.virtual_sdcard?.progress) ?? 0))
      const duration = num(ps.print_duration)
      let state = mapState(ps.state)
      let message = str(ps.message) ?? str(s.display_status?.message)
      if (webhooks.state !== undefined && webhooks.state !== 'ready') {
        state = 'error'
        message = str(webhooks.state_message) ?? message
      }
      const active = state === 'printing' || state === 'paused'
      return {
        state,
        progress: state === 'finished' ? 1 : progress,
        fileName: str(ps.filename),
        elapsedS: duration,
        remainingS: active && duration !== null && progress > 0 ? Math.max(0, duration / progress - duration) : null,
        nozzle: num(s.extruder?.temperature),
        nozzleTarget: num(s.extruder?.target),
        bed: num(s.heater_bed?.temperature),
        bedTarget: num(s.heater_bed?.target),
        light: null,
        message,
      }
    },

    async snapshot(): Promise<Buffer | null> {
      try {
        let url = opts.camera?.snapshotUrl ?? null
        if (!url) url = (await firstWebcam())?.snapshot_url ?? null
        if (!url) return null
        const res = await doFetch(resolveUrl(url), { signal: AbortSignal.timeout(timeoutMs) })
        if (!res.ok) return null
        const buf = Buffer.from(await res.arrayBuffer())
        return buf.length > 0 ? buf : null
      } catch {
        return null
      }
    },

    pause: () => post('/printer/print/pause'),
    resume: () => post('/printer/print/resume'),
    cancel: () => post('/printer/print/cancel'),

    async upload(file, name): Promise<void> {
      const form = new FormData()
      form.append('file', new Blob([new Uint8Array(file)]), name)
      form.append('print', 'true')
      await request('/server/files/upload', { method: 'POST', body: form })
    },

    async setTemp(target, celsius): Promise<void> {
      validateTemp(target, celsius)
      await gcode(`${target === 'nozzle' ? 'M104' : 'M140'} S${celsius}`)
    },

    async setLight(on): Promise<void> {
      if (!light) throw new Error('Esta impressora não tem controle de luz configurado.')
      await gcode(on ? light.on : light.off)
    },

    async home(axes: Axis[]): Promise<void> {
      validateAxes(axes)
      await motionGuard()
      await gcode(`G28 ${axes.map((a) => a.toUpperCase()).join(' ')}`)
    },

    async jog(axis, mm): Promise<void> {
      validateJog(axis, mm)
      await motionGuard()
      await gcode(`G91\nG1 ${axis.toUpperCase()}${mm} F${axis === 'z' ? 600 : 6000}\nG90`)
    },

    cameraStreamUrl: () => streamUrl,

    async fileGrams(fileName): Promise<FilamentGrams[] | null> {
      try {
        const body = await json(`/server/files/metadata?filename=${encodeURIComponent(fileName)}`)
        const r = body?.result ?? {}
        if (Array.isArray(r.filament_weights) && r.filament_weights.length > 0) {
          const out = r.filament_weights
            .map((g: unknown, tool: number) => ({ tool, grams: num(g) }))
            .filter((e: { grams: number | null }) => e.grams !== null && e.grams > 0)
          if (out.length > 0) return out as FilamentGrams[]
        }
        const total = num(r.filament_weight_total)
        return total !== null && total > 0 ? [{ tool: 0, grams: total }] : null
      } catch {
        return null
      }
    },
  }
  return driver
}
