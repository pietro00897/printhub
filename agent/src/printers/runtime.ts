import type { Cloud } from '../cloud'
import type { PrinterConfig } from '../config'
import type { Logger } from '../log'
import { createCommandLane, type CommandLane } from './commands'
import type { PrinterDriver } from './driver'
import { createFlashforgeDriver } from './flashforge'
import { createHistory } from './history'
import { createMonitor } from './monitor'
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
  start(): void
  stop(): Promise<void>
}

export function createDriver(c: PrinterConfig): PrinterDriver {
  return c.driver === 'moonraker'
    ? createMoonrakerDriver({ host: c.host, apiKey: c.apiKey, camera: c.camera, lightGcode: c.lightGcode })
    : createFlashforgeDriver({ host: c.host, serialNumber: c.serialNumber, checkCode: c.checkCode })
}

type RuntimeCloud = Pick<
  Cloud,
  | 'claim' | 'heartbeat' | 'finish' | 'fail' | 'release' | 'download' | 'removeFiles' | 'onJobInserted'
  | 'upsertPrinterStatus' | 'updateAgentPrinters' | 'userId' | 'insertHistory' | 'uploadSnapshot' | 'broadcast' | 'onBroadcast'
>

export function createPrinterRuntime(
  configs: PrinterConfig[],
  cloud: RuntimeCloud,
  log: Pick<Logger, 'info' | 'warn' | 'error'>,
  drivers?: Map<string, PrinterDriver>,
): PrinterRuntime {
  const list = configs.map((c) => ({ printerId: c.printerId, driver: drivers?.get(c.printerId) ?? createDriver(c), kind: c.driver }))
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
  const lane: CommandLane = createCommandLane({ cloud, printers: list, history, log })

  return {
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
      lane.start()
    },
    async stop() {
      monitor.stop()
      snapshots.stop()
      await lane.stop()
      // sem o agente ninguém atualiza o status: o app não deve mostrar a última leitura como se fosse atual
      await monitor.markOffline()
    },
  }
}
