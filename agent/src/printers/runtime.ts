import { existsSync } from 'node:fs'
import type { Cloud } from '../cloud'
import { createAiSettings, createFileStore, type AiSettings } from '../ai/aiSettings'
import { createAlerts } from '../ai/alerts'
import { createDetector, type Detector } from '../ai/detector'
import { createNtfy, type Ntfy } from '../ai/ntfy'
import { createWatcher, type Watcher } from '../ai/watcher'
import type { AiConfig, PrinterConfig } from '../config'
import type { Logger } from '../log'
import { createCommandLane, type CommandLane } from './commands'
import type { PrinterDriver } from './driver'
import { createFlashforgeDriver } from './flashforge'
import { createFlashforgeReadonlyDriver } from './flashforgeReadonly'
import { createHistory } from './history'
import { createMonitor } from './monitor'
import { discoverMoonraker } from './discover'
import { createDiscoveringDriver } from './discovering'
import { createMoonrakerDriver } from './moonraker'
import { createSnapshots } from './snapshots'

export interface PublishedPrinter {
  printerId: string
  driver: string
  capabilities: string[]
  cameraStreamUrl: string | null
}

export interface PrinterRuntime {
  /** Vai para `agents.printers`: sem segredos. Lido no registro, reflete a URL da câmera conhecida até então. */
  readonly published: PublishedPrinter[]
  /** As impressoras Moonraker e seus drivers (para puxar fatiados da pasta de gcodes). */
  readonly moonraker?: Array<{ printerId: string; driver: PrinterDriver }>
  start(): void
  stop(): Promise<void>
}

export interface DriverHooks {
  log?: Pick<Logger, 'info' | 'warn'>
  /** Chamado quando a descoberta acha a impressora num host novo. */
  onHostChange?: () => void
  // injetável nos testes
  discover?: typeof discoverMoonraker
}

export function createDriver(c: PrinterConfig, hooks: DriverHooks = {}): PrinterDriver {
  switch (c.driver) {
    case 'moonraker': {
      const make = (host: string) => createMoonrakerDriver({ host, apiKey: c.apiKey, camera: c.camera, lightGcode: c.lightGcode })
      if (!c.discover) return make(c.host ?? '')
      const find = hooks.discover ?? discoverMoonraker
      return createDiscoveringDriver({
        hostname: c.discover.hostname,
        initialHost: c.host,
        make,
        discover: (hostname) => find({ hostname }),
        onHostChange: hooks.onHostChange,
        log: hooks.log,
      })
    }
    case 'flashforge-readonly':
      return createFlashforgeReadonlyDriver({ host: c.host })
    case 'flashforge':
      return createFlashforgeDriver({ host: c.host, serialNumber: c.serialNumber, checkCode: c.checkCode })
  }
}

export interface RuntimeAi {
  config: AiConfig
  /** Caminho resolvido do modelo (`<baseDir>/models/failure.onnx` por padrão). */
  modelPath: string
  supabaseUrl: string
  /** Onde guardar a última configuração boa da IA (`<baseDir>/ai-settings.json`). */
  settingsFile?: string
  // injetáveis nos testes
  settings?: AiSettings
  ntfy?: Ntfy
  createDetector?: typeof createDetector
  exists?: (path: string) => boolean
}

const RETRY_MODEL_MS = 5 * 60_000

/** Carrega o modelo sob demanda, serializa as inferências (o detector reaproveita um buffer) e tenta de novo depois de um tempo. */
function modelProvider(ai: RuntimeAi, log: Pick<Logger, 'warn'>, now: () => number) {
  const make = ai.createDetector ?? createDetector
  const exists = ai.exists ?? existsSync
  let loaded: Promise<Pick<Detector, 'detect'> | null> | null = null
  let failedAt = 0
  let warned = false
  let queue: Promise<unknown> = Promise.resolve()
  let raw: Detector | null = null

  async function load(): Promise<Pick<Detector, 'detect'> | null> {
    if (!exists(ai.modelPath)) {
      if (!warned) log.warn('Modelo não baixado: rode --download-model')
      warned = true
      return null
    }
    try {
      raw = await make({ modelPath: ai.modelPath, threads: ai.config.threads })
    } catch (e) {
      if (!warned) {
        log.warn(`Não consegui carregar o modelo de IA: ${e instanceof Error ? e.message : String(e)}`)
        log.warn('Modelo não baixado: rode --download-model')
      }
      warned = true
      return null
    }
    const d = raw
    return {
      detect: (jpeg) => {
        const run = queue.then(() => d.detect(jpeg))
        queue = run.catch(() => {})
        return run
      },
    }
  }

  return {
    async get() {
      if (loaded && failedAt && now() - failedAt > RETRY_MODEL_MS) loaded = null
      loaded ??= load().then((d) => {
        failedAt = d ? 0 : now()
        return d
      })
      return loaded
    },
    close() {
      raw?.close()
      raw = null
      loaded = null
    },
    /** Inferência travada: descarta o detector (e o worker) e a fila; o próximo `get()` carrega de novo. */
    recycle() {
      log.warn('Reiniciando o detector da IA.')
      raw?.close()
      raw = null
      loaded = null
      failedAt = 0
      queue = Promise.resolve()
    },
  }
}

type RuntimeCloud = Pick<
  Cloud,
  | 'claim' | 'heartbeat' | 'finish' | 'fail' | 'release' | 'download' | 'removeFiles' | 'onJobInserted'
  | 'upsertPrinterStatus' | 'updateAgentPrinters' | 'userId' | 'insertHistory' | 'uploadSnapshot' | 'broadcast' | 'onBroadcast'
  | 'fetchRecords' | 'uploadAlertSnapshot' | 'insertAlert' | 'getAlertStatus' | 'updateAlert' | 'listOpenAlerts'
>

export function createPrinterRuntime(
  configs: PrinterConfig[],
  cloud: RuntimeCloud,
  log: Pick<Logger, 'info' | 'warn' | 'error'>,
  drivers?: Map<string, PrinterDriver>,
  ai?: RuntimeAi,
  hooks: Pick<DriverHooks, 'discover'> = {},
): PrinterRuntime {
  // definida mais abaixo: o driver só a chama depois de tudo montado
  const onHostChange = () => republishIfChanged()
  const list = configs.map((c) => ({ printerId: c.printerId, driver: drivers?.get(c.printerId) ?? createDriver(c, { ...hooks, log, onHostChange }), kind: c.driver }))
  const map = new Map(list.map((p) => [p.printerId, p.driver]))
  const current = (): PublishedPrinter[] =>
    list.map((p) => ({
      printerId: p.printerId,
      driver: p.kind,
      capabilities: [...p.driver.capabilities],
      cameraStreamUrl: p.driver.cameraStreamUrl(),
    }))
  let lastPublished = JSON.stringify(current())

  /** A URL da câmera só é conhecida depois do primeiro status: se mudou desde o registro, atualiza o agente. */
  function republishIfChanged(): void {
    const now = current()
    const json = JSON.stringify(now)
    if (json === lastPublished) return
    cloud.updateAgentPrinters(now).then(
      () => {
        lastPublished = json
      },
      (e: unknown) => log.warn(`Não consegui atualizar as impressoras do agente: ${e instanceof Error ? e.message : String(e)}`),
    )
  }

  const history = createHistory({ cloud, drivers: map, log })
  const monitor = createMonitor({ cloud, history, printers: list, log, isViewed: (id) => snapshots.isViewed(id), onFirstStatus: () => republishIfChanged() })
  const snapshots = createSnapshots({
    cloud,
    printers: list,
    stateOf: (id) => monitor.stateOf(id),
    onPath: (id, path) => monitor.setSnapshotPath(id, path),
    log,
  })
  const aiOn = ai !== undefined && ai.config.enabled
  const settings = aiOn ? (ai.settings ?? createAiSettings({ cloud, log, store: ai.settingsFile ? createFileStore(ai.settingsFile) : undefined })) : null
  const ntfy = aiOn ? (ai.ntfy ?? createNtfy({ log })) : null
  const models = aiOn ? modelProvider(ai, log, Date.now) : null
  const watchers: Watcher[] = []
  if (aiOn && settings && ntfy && models) {
    const alerts = createAlerts({
      cloud,
      ntfy,
      settings,
      actionUrl: `${ai.supabaseUrl.replace(/\/+$/, '')}/functions/v1/ai-action`,
      log,
    })
    for (const p of list) {
      watchers.push(
        createWatcher({
          printerId: p.printerId,
          driver: p.driver,
          monitor,
          settings,
          alerts,
          detector: () => models.get(),
          recycleDetector: () => models.recycle(),
          log,
          intervalMs: ai.config.intervalS * 1000,
        }),
      )
    }
  }
  const lane: CommandLane = createCommandLane({
    cloud,
    printers: list,
    history,
    log,
    // o "Enviar teste" do ntfy: o agente só anuncia a capability quando há tópico
    extraCaps: () => (settings?.ntfy() ? ['notify'] : []),
    notify: async (title, message) => {
      const n = settings?.ntfy()
      if (!n || !ntfy) throw new Error('Tópico do ntfy não configurado.')
      await ntfy.notify({ server: n.server, topic: n.topic, title, message, priority: 'default' })
    },
  })

  return {
    moonraker: list.filter((p) => p.kind === 'moonraker').map((p) => ({ printerId: p.printerId, driver: p.driver })),
    get published() {
      const now = current()
      lastPublished = JSON.stringify(now)
      return now
    },
    start() {
      if (list.length === 0) return
      log.info(`Impressoras: monitorando ${list.length}.`)
      snapshots.start()
      monitor.start()
      settings?.start()
      for (const w of watchers) w.start()
      lane.start()
    },
    async stop() {
      for (const w of watchers) w.stop()
      settings?.stop()
      models?.close()
      monitor.stop()
      snapshots.stop()
      await lane.stop()
      // sem o agente ninguém atualiza o status: o app não deve mostrar a última leitura como se fosse atual
      await monitor.markOffline()
    },
  }
}
