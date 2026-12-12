import type { PrinterDriver, RemoteFile } from './driver'
import { assertIdleForMotion, validateAxes, validateJog, validateTemp } from './limits'
import type { Axis, Capability, FetchFn, FilamentGrams, FinishedJob, PrinterState, PrinterStatus } from './types'

export interface MoonrakerOptions {
  host: string
  apiKey?: string | null
  camera?: { snapshotUrl?: string | null; streamUrl?: string | null } | null
  /** G-code de luz; sem isto a capability `light` fica desligada. */
  lightGcode?: { on: string; off: string } | null
  fetch?: FetchFn
  timeoutMs?: number
  /** Tempo máximo de um download de arquivo (padrão 120 s). */
  downloadTimeoutMs?: number
}

const QUERY = 'print_stats&virtual_sdcard&extruder&heater_bed&display_status&webhooks'
const OFFLINE = 'Impressora sem resposta.'
const MAX_DOWNLOAD_BYTES = 52428800 // 50 MB, o limite do catálogo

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
      return 'idle' // standby; cancelled também: o fim cancelado é decidido pelo histórico (finishedJob), não pelo estado
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const round1 = (n: number): number => Math.round(n * 10) / 10
const baseName = (n: string): string => (n.split(/[\\/]/).pop() ?? n).trim().toLowerCase()

interface JobMeta {
  total: number | null
  weightTotal: number | null
  weights: number[]
}

function readMeta(m: any): JobMeta | null {
  if (!m || typeof m !== 'object') return null
  const weights = Array.isArray(m.filament_weights)
    ? m.filament_weights.map((g: unknown) => num(g) ?? 0)
    : []
  const meta = { total: num(m.filament_total), weightTotal: num(m.filament_weight_total), weights }
  return meta.total !== null || meta.weightTotal !== null || weights.some((g: number) => g > 0) ? meta : null
}

/** Gramas por ferramenta: `total` repartido pelo peso de cada ferramenta (ou tudo na 0 sem a divisão). */
function splitGrams(total: number, weights: number[]): FilamentGrams[] | null {
  if (!(total > 0)) return null
  const sum = weights.reduce((a, b) => a + b, 0)
  if (sum <= 0 || weights.filter((g) => g > 0).length <= 1) {
    const tool = Math.max(0, weights.findIndex((g) => g > 0))
    return [{ tool, grams: round1(total) }]
  }
  return weights.map((g, tool) => ({ tool, grams: round1((total * g) / sum) })).filter((e) => e.grams > 0)
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

export function createMoonrakerDriver(opts: MoonrakerOptions): PrinterDriver {
  const doFetch: FetchFn = opts.fetch ?? fetch
  const base = baseUrl(opts.host)
  const timeoutMs = opts.timeoutMs ?? 10_000
  const downloadTimeoutMs = opts.downloadTimeoutMs ?? 120_000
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

  async function request(path: string, init: RequestInit = {}, timeout = timeoutMs): Promise<Response> {
    const headers = new Headers(init.headers)
    if (opts.apiKey) headers.set('X-Api-Key', opts.apiKey)
    let res: Response
    try {
      res = await doFetch(`${base}${path}`, { ...init, headers, signal: AbortSignal.timeout(timeout) })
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

    async listFiles(): Promise<RemoteFile[]> {
      const body = await json('/server/files/list?root=gcodes')
      const list: unknown[] = Array.isArray(body?.result) ? body.result : []
      const out: RemoteFile[] = []
      for (const f of list as any[]) {
        const modified = num(f?.modified)
        const size = num(f?.size)
        if (typeof f?.path === 'string' && f.path !== '' && modified !== null && size !== null) out.push({ path: f.path, modified, size })
      }
      return out
    },

    async fileMetadata(path): Promise<Record<string, unknown> | null> {
      const body = await json(`/server/files/metadata?filename=${encodeURIComponent(path)}`)
      const r = body?.result
      return r && typeof r === 'object' ? (r as Record<string, unknown>) : null
    },

    async downloadFile(path, maxBytes = MAX_DOWNLOAD_BYTES): Promise<Buffer> {
      const segments = path.split('/')
      if (path === '' || segments.some((s) => s === '' || s === '.' || s === '..')) throw new Error('Caminho de arquivo inválido.')
      const res = await request(`/server/files/gcodes/${segments.map(encodeURIComponent).join('/')}`, {}, downloadTimeoutMs)
      const tooBig = () => new Error(`Arquivo acima do limite de ${Math.round(maxBytes / 1048576)} MB.`)
      const declared = Number(res.headers.get('content-length'))
      if (Number.isFinite(declared) && declared > maxBytes) {
        void res.body?.cancel().catch(() => {})
        throw tooBig()
      }
      let buf: Buffer
      try {
        buf = Buffer.from(await res.arrayBuffer())
      } catch {
        throw new Error(OFFLINE)
      }
      if (buf.length > maxBytes) throw tooBig()
      return buf
    },

    async finishedJob(fileName): Promise<FinishedJob | null> {
      try {
        const body = await json('/server/history/list?limit=5&order=desc')
        const jobs: any[] = Array.isArray(body?.result?.jobs) ? body.result.jobs : []
        const want = fileName ? baseName(fileName) : null
        const job = jobs.find((j) => j && typeof j === 'object' && (want === null || (typeof j.filename === 'string' && baseName(j.filename) === want)))
        const id = job?.job_id
        if (!job || (typeof id !== 'string' && typeof id !== 'number') || String(id) === '') return null
        const status = job.status
        if (status === 'in_progress') return null
        const result: FinishedJob['result'] = status === 'completed' ? 'completed' : status === 'cancelled' ? 'cancelled' : 'error'
        const name = str(job.filename) ?? fileName ?? 'Impressão'

        let meta = readMeta(job.metadata)
        if (!meta) {
          try {
            meta = readMeta((await json(`/server/files/metadata?filename=${encodeURIComponent(name)}`))?.result)
          } catch {
            meta = null
          }
        }
        const used = num(job.filament_used)
        const ratio = used !== null && meta?.total ? used / meta.total : null
        const progress = ratio === null ? null : Math.min(1, Math.max(0, ratio))
        const weightTotal = meta ? (meta.weightTotal ?? (meta.weights.reduce((a, b) => a + b, 0) || null)) : null
        let usedGrams: FilamentGrams[] | null = null
        if (meta && weightTotal) {
          if (result === 'completed') usedGrams = splitGrams(weightTotal, meta.weights)
          else if (progress !== null) usedGrams = splitGrams(weightTotal * progress, meta.weights)
        }
        return { externalId: String(id), result, fileName: name, usedGrams, progress }
      } catch {
        return null
      }
    },
  }
  return driver
}
