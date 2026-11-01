import { describe, expect, it, vi } from 'vitest'
import { createPrinterRuntime } from './runtime'

describe('createPrinterRuntime', () => {
  it('publica capabilities (com homeAxes no Moonraker) sem segredos', () => {
    const cloud = {} as never
    const rt = createPrinterRuntime(
      [
        { printerId: 'a', driver: 'moonraker', host: '10.0.0.2', discover: null, apiKey: 'SEGREDO', camera: { snapshotUrl: null, streamUrl: null }, lightGcode: null },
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

describe('createDriver', () => {
  it('flashforge-readonly: só câmera, publicado com o nome do driver', () => {
    const rt = createPrinterRuntime([{ printerId: 'c', driver: 'flashforge-readonly', host: '10.0.0.9' }], {} as never, { info: vi.fn(), warn: vi.fn(), error: vi.fn() })
    expect(rt.published).toEqual([{ printerId: 'c', driver: 'flashforge-readonly', capabilities: ['camera'], cameraStreamUrl: 'http://10.0.0.9:8080/?action=stream' }])
  })
})

describe('createDriver com discover', () => {
  const cfg = { printerId: 'n', driver: 'moonraker' as const, host: null, discover: { hostname: 'mkspi' }, apiKey: null, camera: { snapshotUrl: null, streamUrl: '/webcam/?action=stream' }, lightGcode: null }
  const log = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })

  it('sem host: publica sem câmera até achar; capabilities do Moonraker', () => {
    const rt = createPrinterRuntime([cfg], {} as never, log())
    expect(rt.published[0]).toMatchObject({ printerId: 'n', driver: 'moonraker', cameraStreamUrl: null })
    expect(rt.published[0].capabilities).toContain('homeAxes')
  })

  it('com host: a URL relativa da câmera é resolvida contra ele', () => {
    const rt = createPrinterRuntime([{ ...cfg, host: '10.0.0.7' }], {} as never, log())
    expect(rt.published[0].cameraStreamUrl).toBe('http://10.0.0.7/webcam/?action=stream')
  })

  it('ao achar a impressora, republica a URL da câmera no agente', async () => {
    vi.useFakeTimers()
    const updateAgentPrinters = vi.fn(async () => {})
    const cloud = {
      claim: vi.fn(async () => null), heartbeat: vi.fn(), finish: vi.fn(), fail: vi.fn(), release: vi.fn(), download: vi.fn(), removeFiles: vi.fn(),
      onJobInserted: vi.fn(() => ({ unsubscribe: vi.fn() })),
      upsertPrinterStatus: vi.fn(async () => {}), updateAgentPrinters, userId: vi.fn(async () => 'u1'),
      insertHistory: vi.fn(), uploadSnapshot: vi.fn(), broadcast: vi.fn(), onBroadcast: vi.fn(() => ({ unsubscribe: vi.fn() })),
      fetchRecords: vi.fn(async () => []),
    }
    const discover = vi.fn(async () => ({ host: '127.0.0.1:1', others: [] })) // porta fechada: o status falha, mas a descoberta já avisou
    const l = log()
    const rt = createPrinterRuntime([cfg], cloud as never, l, undefined, undefined, { discover })
    expect(rt.published[0].cameraStreamUrl).toBeNull()
    rt.start()
    await vi.advanceTimersByTimeAsync(50)
    expect(discover).toHaveBeenCalledWith({ hostname: 'mkspi' })
    expect(l.info).toHaveBeenCalledWith('Impressora mkspi encontrada em 127.0.0.1:1.')
    expect(updateAgentPrinters).toHaveBeenCalledWith([expect.objectContaining({ printerId: 'n', cameraStreamUrl: 'http://127.0.0.1:1/webcam/?action=stream' })])
    await rt.stop()
    vi.useRealTimers()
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
      fetchRecords: vi.fn(async () => []), uploadAlertSnapshot: vi.fn(), insertAlert: vi.fn(), getAlertStatus: vi.fn(), updateAlert: vi.fn(), listOpenAlerts: vi.fn(async () => []),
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

describe('runtime: IA', () => {
  const printing = { state: 'printing', progress: 0.3, fileName: 'a.gcode', elapsedS: 600, remainingS: 100, nozzle: 200, nozzleTarget: 200, bed: 60, bedTarget: 60, light: null, message: null }
  function setup(modelExists: boolean) {
    const driver = { capabilities: ['pause'], status: vi.fn(async () => printing), cameraStreamUrl: () => null, snapshot: vi.fn(async () => Buffer.from('jpg')), pause: vi.fn(async () => {}) }
    const cloud = {
      claim: vi.fn(async () => null), heartbeat: vi.fn(), finish: vi.fn(), fail: vi.fn(), release: vi.fn(), download: vi.fn(), removeFiles: vi.fn(),
      onJobInserted: vi.fn(() => ({ unsubscribe: vi.fn() })),
      upsertPrinterStatus: vi.fn(async () => {}), updateAgentPrinters: vi.fn(async () => {}), userId: vi.fn(async () => 'u1'),
      insertHistory: vi.fn(), uploadSnapshot: vi.fn(), broadcast: vi.fn(), onBroadcast: vi.fn(() => ({ unsubscribe: vi.fn() })),
      fetchRecords: vi.fn(async () => []), uploadAlertSnapshot: vi.fn(), insertAlert: vi.fn(), getAlertStatus: vi.fn(), updateAlert: vi.fn(), listOpenAlerts: vi.fn(async () => []),
    }
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
    const detect = vi.fn(async () => ({ score: 0.02, detections: [] }))
    const close = vi.fn()
    const createDetector = vi.fn(async () => ({ detect, close }))
    const rt = createPrinterRuntime(
      [{ printerId: 'p1', driver: 'flashforge', host: 'h', serialNumber: 's', checkCode: 'c' }],
      cloud as never, log, new Map([['p1', driver as never]]),
      {
        config: { enabled: true, intervalS: 15, modelPath: null, modelUrl: 'u', modelSha256: 'h', threads: 2 },
        modelPath: '/m/failure.onnx', supabaseUrl: 'https://x.supabase.co', createDetector: createDetector as never, exists: () => modelExists,
      },
    )
    return { rt, cloud, log, detect, createDetector, close }
  }

  it('sem o modelo: ai_state error e a mensagem do --download-model, sem quebrar', async () => {
    vi.useFakeTimers()
    const t = setup(false)
    t.rt.start()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(t.log.warn).toHaveBeenCalledWith('Modelo não baixado: rode --download-model')
    expect(t.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ ai_state: 'error' }))
    expect(t.createDetector).not.toHaveBeenCalled()
    await t.rt.stop()
    vi.useRealTimers()
  })

  it('falha ao carregar o onnxruntime também vira error', async () => {
    vi.useFakeTimers()
    const t = setup(true)
    t.createDetector.mockRejectedValue(new Error('dlopen falhou'))
    t.rt.start()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(t.log.warn).toHaveBeenCalledWith('Modelo não baixado: rode --download-model')
    expect(t.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ ai_state: 'error' }))
    await t.rt.stop()
    vi.useRealTimers()
  })

  it('com o modelo: observa e publica o score', async () => {
    vi.useFakeTimers()
    const t = setup(true)
    t.rt.start()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(t.detect).toHaveBeenCalled()
    expect(t.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ ai_state: 'watching', ai_score: 0.02 }))
    await t.rt.stop()
    vi.useRealTimers()
  })

  it('inferência travada: erro após 30 s, detector reciclado e recriado no ciclo seguinte', async () => {
    vi.useFakeTimers()
    const t = setup(true)
    t.detect.mockImplementationOnce(() => new Promise(() => {}))
    t.rt.start()
    await vi.advanceTimersByTimeAsync(15_000 + 31_000)
    expect(t.close).toHaveBeenCalledTimes(1)
    expect(t.log.warn).toHaveBeenCalledWith(expect.stringContaining('passou de 30 s'))
    await vi.advanceTimersByTimeAsync(40_000)
    expect(t.createDetector).toHaveBeenCalledTimes(2)
    expect(t.cloud.upsertPrinterStatus).toHaveBeenLastCalledWith(expect.objectContaining({ ai_state: 'watching' }))
    await t.rt.stop()
    vi.useRealTimers()
  })
})
