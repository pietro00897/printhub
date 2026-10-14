import { describe, expect, it, vi } from 'vitest'
import { createPrinterRuntime } from './runtime'

describe('createPrinterRuntime', () => {
  it('publica capabilities (com homeAxes no Moonraker) sem segredos', () => {
    const cloud = {} as never
    const rt = createPrinterRuntime(
      [
        { printerId: 'a', driver: 'moonraker', host: '10.0.0.2', apiKey: 'SEGREDO', camera: { snapshotUrl: null, streamUrl: null }, lightGcode: null },
        { printerId: 'b', driver: 'flashforge', host: '10.0.0.3', serialNumber: 'SN', checkCode: 'CHECK' },
      ],
      cloud,
      { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    )
    expect(rt.published[0].capabilities).toContain('homeAxes')
    expect(rt.published[1].capabilities).toContain('home')
    expect(rt.published[1].capabilities).not.toContain('homeAxes')
    expect(JSON.stringify(rt.published)).not.toMatch(/SEGREDO|CHECK|SN"/)
  })
})

describe('runtime: câmera e encerramento', () => {
  const status = { state: 'idle', progress: 0, fileName: null, elapsedS: null, remainingS: null, nozzle: 25, nozzleTarget: 0, bed: 25, bedTarget: 0, light: null, message: null }
  function setup() {
    let url: string | null = null
    const driver = {
      capabilities: ['camera'],
      status: vi.fn(async () => {
        url = 'http://10.0.0.3:8080/?action=stream'
        return status
      }),
      cameraStreamUrl: () => url,
      snapshot: vi.fn(async () => null),
    }
    const cloud = {
      claim: vi.fn(async () => null), heartbeat: vi.fn(), finish: vi.fn(), fail: vi.fn(), release: vi.fn(), download: vi.fn(), removeFiles: vi.fn(),
      onJobInserted: vi.fn(() => ({ unsubscribe: vi.fn() })),
      upsertPrinterStatus: vi.fn(async () => {}), updateAgentPrinters: vi.fn(async () => {}), userId: vi.fn(async () => 'u1'),
      insertHistory: vi.fn(), uploadSnapshot: vi.fn(), broadcast: vi.fn(), onBroadcast: vi.fn(() => ({ unsubscribe: vi.fn() })),
    }
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const rt = createPrinterRuntime(
      [{ printerId: 'p1', driver: 'flashforge', host: 'h', serialNumber: 's', checkCode: 'c' }],
      cloud as never, log, new Map([['p1', driver as never]]),
    )
    return { rt, cloud, driver }
  }

  it('republica agents.printers quando a URL da câmera aparece no primeiro status', async () => {
    vi.useFakeTimers()
    const t = setup()
    expect(t.rt.published[0].cameraStreamUrl).toBeNull() // lido no registro, antes do primeiro status
    t.rt.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.cloud.updateAgentPrinters).toHaveBeenCalledTimes(1)
    expect(t.cloud.updateAgentPrinters).toHaveBeenCalledWith([expect.objectContaining({ printerId: 'p1', cameraStreamUrl: 'http://10.0.0.3:8080/?action=stream' })])
    await t.rt.stop()
    vi.useRealTimers()
  })

  it('não republica se a URL não mudou', async () => {
    vi.useFakeTimers()
    const t = setup()
    t.driver.status()
    expect(t.rt.published[0].cameraStreamUrl).not.toBeNull()
    t.rt.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.cloud.updateAgentPrinters).not.toHaveBeenCalled()
    await t.rt.stop()
    vi.useRealTimers()
  })

  it('stop() publica offline para as impressoras', async () => {
    vi.useFakeTimers()
    const t = setup()
    t.rt.start()
    await vi.advanceTimersByTimeAsync(0)
    t.cloud.upsertPrinterStatus.mockClear()
    await t.rt.stop()
    expect(t.cloud.upsertPrinterStatus).toHaveBeenCalledWith(expect.objectContaining({ printer_id: 'p1', state: 'offline' }))
    vi.useRealTimers()
  })
})
