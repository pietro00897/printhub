import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobRow } from '../cloud'
import { createJobLoop } from '../jobs/loop'
import { createCommandLane } from './commands'
import type { PrinterDriver } from './driver'
import type { Capability, PrinterStatus } from './types'

const NOW = Date.parse('2026-10-14T12:00:00Z')
const status = (state: PrinterStatus['state'] = 'idle'): PrinterStatus => ({
  state, progress: 0, fileName: null, elapsedS: null, remainingS: null, nozzle: 25, nozzleTarget: 0, bed: 25, bedTarget: 0, light: null, message: null,
})
const job = (payload: Record<string, unknown>, over: Partial<JobRow> = {}): JobRow => ({
  id: 'j1', owner_id: 'o', kind: 'printer', status: 'running', requires: 'printer:p1', payload: { printerId: 'p1', ...payload },
  result: null, error: null, agent_id: 'a', attempts: 1, created_at: new Date(NOW - 1000).toISOString(), claimed_at: new Date(NOW).toISOString(), ...over,
})

function setup(jobs: JobRow[], caps: Capability[] = ['pause', 'upload', 'temp', 'light', 'jog', 'home', 'ifs'], state: PrinterStatus['state'] = 'idle', fileName: string | null = null, extra: { notify?: (t: string, m: string) => Promise<void>; extraCaps?: () => string[] } = {}) {
  const queue = [...jobs]
  const cloud = {
    claim: vi.fn(async () => queue.shift() ?? null),
    heartbeat: vi.fn(async () => 'running' as const),
    finish: vi.fn(async () => {}), fail: vi.fn(async () => {}), release: vi.fn(async () => {}),
    download: vi.fn(async () => Buffer.from('gcode')), removeFiles: vi.fn(async () => {}),
    onJobInserted: vi.fn(() => ({ unsubscribe: vi.fn() })),
  }
  const driver = {
    capabilities: caps,
    status: vi.fn(async () => ({ ...status(state), fileName })),
    pause: vi.fn(async () => {}), resume: vi.fn(async () => {}), cancel: vi.fn(async () => {}),
    upload: vi.fn(async () => {}), setTemp: vi.fn(async () => {}), setLight: vi.fn(async () => {}),
    home: vi.fn(async () => {}), jog: vi.fn(async () => {}),
  } as unknown as PrinterDriver & Record<string, ReturnType<typeof vi.fn>>
  const history = { noteStart: vi.fn() }
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const lane = createCommandLane({ cloud, printers: [{ printerId: 'p1', driver }], history, log, ...extra })
  return { lane, cloud, driver, history }
}

async function run(t: ReturnType<typeof setup>) {
  t.lane.start()
  await vi.advanceTimersByTimeAsync(0)
  await t.lane.stop()
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('command lane', () => {
  it('claim com printer:<id> e finish com o status', async () => {
    const t = setup([job({ action: 'pause' })], undefined, 'printing')
    await run(t)
    expect(t.cloud.claim).toHaveBeenCalledWith(['printer:p1'])
    expect(t.driver.pause).toHaveBeenCalled()
    expect(t.cloud.finish).toHaveBeenCalledWith('j1', { status: expect.objectContaining({ state: 'printing' }) })
  })

  it('pausar sem imprimir falha', async () => {
    const t = setup([job({ action: 'pause' })])
    await run(t)
    expect(t.cloud.fail).toHaveBeenCalledWith('j1', 'A impressora não está imprimindo.')
  })

  it('temp usa value e valida limites; jog valida distância', async () => {
    const t = setup([job({ action: 'temp', target: 'nozzle', value: 210 }), job({ action: 'temp', target: 'bed', value: 500 }, { id: 'j2' }), job({ action: 'jog', axis: 'x', mm: 80 }, { id: 'j3' })])
    await run(t)
    expect(t.driver.setTemp).toHaveBeenCalledWith('nozzle', 210)
    expect(t.driver.setTemp).toHaveBeenCalledTimes(1)
    expect(t.cloud.fail).toHaveBeenCalledWith('j2', expect.stringContaining('fora do limite'))
    expect(t.cloud.fail).toHaveBeenCalledWith('j3', expect.stringContaining('fora do limite'))
  })

  it('jog e home durante a impressão são recusados', async () => {
    const t = setup([job({ action: 'jog', axis: 'x', mm: 1 }), job({ action: 'home', axes: [] }, { id: 'j2' })], undefined, 'printing')
    await run(t)
    expect(t.driver.jog).not.toHaveBeenCalled()
    expect(t.driver.home).not.toHaveBeenCalled()
    expect(t.cloud.fail).toHaveBeenCalledTimes(2)
  })

  it('home: [] leva todos; por eixo exige homeAxes', async () => {
    const t = setup([job({ action: 'home', axes: [] }), job({ action: 'home', axes: ['x'] }, { id: 'j2' })])
    await run(t)
    expect(t.driver.home).toHaveBeenCalledWith(['x', 'y', 'z'])
    expect(t.driver.home).toHaveBeenCalledTimes(1)
    expect(t.cloud.fail).toHaveBeenCalledWith('j2', expect.stringContaining('home por eixo'))
    const u = setup([job({ action: 'home', axes: ['x'] })], ['home', 'homeAxes'])
    await run(u)
    expect(u.driver.home).toHaveBeenCalledWith(['x'])
  })

  it('capability ausente e payload inválido falham em pt-BR', async () => {
    const t = setup([job({ action: 'light', on: true }), job({ action: 'dance' }, { id: 'j2' }), job({ action: 'light', on: 'sim' }, { id: 'j3' })], ['pause'])
    await run(t)
    expect(t.cloud.fail).toHaveBeenCalledWith('j1', 'Esta impressora não suporta controlar a luz.')
    expect(t.cloud.fail).toHaveBeenCalledWith('j2', 'Comando desconhecido.')
    expect(t.cloud.fail).toHaveBeenCalledWith('j3', 'Esta impressora não suporta controlar a luz.')
  })

  it('job expirado (>2 min entre criação e claim, hora do servidor) falha sem executar', async () => {
    const t = setup([job({ action: 'light', on: true }, { created_at: new Date(NOW - 3 * 60_000).toISOString() })])
    await run(t)
    expect(t.cloud.fail).toHaveBeenCalledWith('j1', 'Comando expirou')
    expect(t.driver.setLight).not.toHaveBeenCalled()
  })

  it('relógio local errado não expira nem libera: só vale claimed_at - created_at', async () => {
    // o relógio do agente (fake timers) está em 2026, mas o servidor criou e pegou o job em 2030, 5 s depois
    const created = Date.parse('2030-01-01T00:00:00Z')
    const t = setup([job({ action: 'light', on: true }, { created_at: new Date(created).toISOString(), claimed_at: new Date(created + 5_000).toISOString() })])
    await run(t)
    expect(t.driver.setLight).toHaveBeenCalledWith(true)
  })

  it('pausar com outro arquivo na impressora é recusado; sem fileName no payload segue como antes', async () => {
    const changed = setup([job({ action: 'pause', fileName: 'a.gcode' })], undefined, 'printing', 'b.gcode')
    await run(changed)
    expect(changed.driver.pause).not.toHaveBeenCalled()
    expect(changed.cloud.fail).toHaveBeenCalledWith('j1', 'A impressão mudou; atualize a tela.')
    const same = setup([job({ action: 'cancel', fileName: 'a.gcode' })], undefined, 'printing', 'a.gcode')
    await run(same)
    expect(same.driver.cancel).toHaveBeenCalled()
    const legacy = setup([job({ action: 'resume' })], undefined, 'paused', 'qualquer.gcode')
    await run(legacy)
    expect(legacy.driver.resume).toHaveBeenCalled()
  })

  it('print: baixa, envia, lembra projeto/peça e apaga a entrada', async () => {
    const t = setup([job({ action: 'print', cleanup: true, path: 'u/j/x.gcode', fileName: 'x.gcode', projectId: 'pr', partId: 'pa', ifs: { toolSlots: [2, 1] } })])
    await run(t)
    expect(t.cloud.download).toHaveBeenCalledWith('u/j/x.gcode')
    expect(t.driver.upload).toHaveBeenCalledWith(expect.any(Buffer), 'x.gcode', { ifs: { toolSlots: [2, 1] } })
    expect(t.history.noteStart).toHaveBeenCalledWith('p1', { fileName: 'x.gcode', projectId: 'pr', partId: 'pa' })
    expect(t.cloud.removeFiles).toHaveBeenCalledWith(['u/j/x.gcode'])
    expect(t.cloud.finish).toHaveBeenCalled()
  })

  it('print sem cleanup (saída do fatiamento) mantém o objeto no bucket', async () => {
    const t = setup([job({ action: 'print', path: 'u/j/output.gcode.3mf', fileName: 'x.gcode.3mf' })])
    await run(t)
    expect(t.driver.upload).toHaveBeenCalled()
    expect(t.cloud.removeFiles).not.toHaveBeenCalled()
    expect(t.cloud.finish).toHaveBeenCalled()
  })

  it('print com cleanup falso/inválido também mantém o objeto', async () => {
    const t = setup([job({ action: 'print', cleanup: 'true', path: 'p', fileName: 'x.gcode' })])
    await run(t)
    expect(t.cloud.removeFiles).not.toHaveBeenCalled()
  })

  it('print com impressora ocupada ou slots inválidos falha sem baixar', async () => {
    const busy = setup([job({ action: 'print', path: 'p', fileName: 'x.gcode' })], undefined, 'printing')
    await run(busy)
    expect(busy.cloud.fail).toHaveBeenCalledWith('j1', 'A impressora está ocupada.')
    expect(busy.cloud.download).not.toHaveBeenCalled()
    const bad = setup([job({ action: 'print', path: 'p', fileName: 'x.gcode', ifs: { toolSlots: [9] } })])
    await run(bad)
    expect(bad.cloud.fail).toHaveBeenCalledWith('j1', expect.stringContaining('Slots da IFS'))
  })

  it('impressora desconhecida na fila falha', async () => {
    const t = setup([job({ action: 'pause' }, { requires: 'printer:zzz' })])
    await run(t)
    expect(t.cloud.fail).toHaveBeenCalledWith('j1', 'Impressora não configurada neste agente.')
  })

  it('heartbeat durante um upload longo', async () => {
    const t = setup([job({ action: 'print', path: 'p', fileName: 'x.gcode' })])
    vi.mocked(t.driver.upload).mockImplementation(() => new Promise((r) => setTimeout(r, 35_000)))
    t.lane.start()
    await vi.advanceTimersByTimeAsync(35_000)
    expect(t.cloud.heartbeat.mock.calls.length).toBeGreaterThanOrEqual(3)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(t.cloud.finish).toHaveBeenCalled()
    await t.lane.stop()
  })

  it('é independente do loop principal: fatiamento longo não bloqueia o pause', async () => {
    const t = setup([job({ action: 'pause' })], undefined, 'printing')
    const mainCloud = {
      claim: vi.fn(async () => ({ ...job({ fileName: 'a.stl' }), kind: 'slice' as const, requires: 'slice:orca' })),
      heartbeat: vi.fn(async () => 'running' as const), finish: vi.fn(async () => {}), fail: vi.fn(async () => {}), release: vi.fn(async () => {}),
      presence: vi.fn(async () => ({ paused: false })), requeueStale: vi.fn(async () => 0), listOldOutputs: vi.fn(async () => []),
      removeFiles: vi.fn(async () => {}), onJobInserted: vi.fn(() => ({ unsubscribe: vi.fn() })),
    }
    const loop = createJobLoop({
      cloud: mainCloud,
      handlers: { slice: () => new Promise(() => {}), market: async () => ({ result: 1 }) },
      caps: ['slice:orca'], log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    })
    loop.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(loop.state.kind).toBe('working')
    t.lane.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.driver.pause).toHaveBeenCalled()
    expect(t.cloud.finish).toHaveBeenCalled()
    await t.lane.stop()
  })

  it('job notify: claim com a capability extra, envia e conclui', async () => {
    const notify = vi.fn(async () => {})
    const t = setup([job({ title: 'Teste', message: 'Olá' }, { kind: 'notify', requires: 'notify', payload: { title: 'Teste', message: 'Olá' } })], undefined, 'idle', null, { notify, extraCaps: () => ['notify'] })
    await run(t)
    expect(t.cloud.claim).toHaveBeenCalledWith(['printer:p1', 'notify'])
    expect(notify).toHaveBeenCalledWith('Teste', 'Olá')
    expect(t.cloud.finish).toHaveBeenCalledWith('j1', { sent: true })
  })

  it('job notify: falha do ntfy, payload inválido ou sem notify viram fail', async () => {
    const bad = vi.fn(async () => {
      throw new Error('ntfy fora do ar')
    })
    const mk = (id: string, payload: Record<string, unknown>) => job(payload, { id, kind: 'notify', requires: 'notify', payload })
    const t = setup([mk('j1', { title: 'a', message: 'b' }), mk('j2', { title: 1 })], undefined, 'idle', null, { notify: bad })
    await run(t)
    expect(t.cloud.fail).toHaveBeenCalledWith('j1', 'ntfy fora do ar')
    expect(t.cloud.fail).toHaveBeenCalledWith('j2', 'Notificação inválida.')
    const u = setup([mk('j3', { title: 'a', message: 'b' })])
    await run(u)
    expect(u.cloud.fail).toHaveBeenCalledWith('j3', 'Notificações não configuradas neste agente.')
  })
})
