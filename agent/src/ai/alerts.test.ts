import { describe, expect, it, vi } from 'vitest'
import { createAlerts, NO_CLOUD_NOTE, sha256hex } from './alerts'
import type { NotifyOptions } from './ntfy'

function setup(topic: string | null = 'printhub-abc') {
  const cloud = {
    uploadAlertSnapshot: vi.fn(async (p: string, id: string) => `u1/${p}/alerts/${id}.jpg`),
    insertAlert: vi.fn(async () => {}),
    getAlertStatus: vi.fn(async () => 'open' as const),
    updateAlert: vi.fn(async () => {}),
    listOpenAlerts: vi.fn(async () => [] as Array<{ id: string; created_at: string }>),
  }
  const ntfy = { notify: vi.fn(async (_o: NotifyOptions) => {}) }
  const log = { info: vi.fn(), warn: vi.fn() }
  const alerts = createAlerts({
    cloud,
    ntfy,
    settings: { ntfy: () => (topic ? { server: 'https://ntfy.sh', topic } : null) },
    actionUrl: 'https://x.supabase.co/functions/v1/ai-action',
    log,
    shrink: async (j) => j,
    newId: () => 'alert-1',
    newToken: () => 'TOKEN-SECRETO',
  })
  return { alerts, cloud, ntfy, log }
}
const input = { printerId: 'p1', printerName: 'Ender', fileName: 'a.gcode', score: 0.52, jpeg: Buffer.from('jpg'), autoPauseMin: 5 }

describe('alerts.open', () => {
  it('sobe a foto, grava só o hash do token e manda o ntfy com as actions', async () => {
    const t = setup()
    expect(await t.alerts.open(input)).toEqual({ id: 'alert-1' })
    await t.alerts.flush()
    expect(t.cloud.uploadAlertSnapshot).toHaveBeenCalledWith('p1', 'alert-1', input.jpeg)
    expect(t.cloud.insertAlert).toHaveBeenCalledWith({
      id: 'alert-1', printer_id: 'p1', score: 0.52, snapshot_path: 'u1/p1/alerts/alert-1.jpg', file_name: 'a.gcode', action_token_hash: sha256hex('TOKEN-SECRETO'),
    })
    expect(JSON.stringify(t.cloud.insertAlert.mock.calls)).not.toContain('TOKEN-SECRETO')
    const n = { ...t.ntfy.notify.mock.calls[0][0], actions: t.ntfy.notify.mock.calls[0][0].actions ?? [] }
    expect(n).toMatchObject({
      server: 'https://ntfy.sh', topic: 'printhub-abc', title: 'Possível falha na Ender',
      message: 'Score 0,52 · a.gcode · pausarei em 5 min se você não responder', priority: 'urgent', image: input.jpeg,
    })
    expect(n.actions.map((a) => a.label)).toEqual(['Pausar agora', 'Está tudo bem'])
    expect(n.actions.every((a) => a.url === 'https://x.supabase.co/functions/v1/ai-action')).toBe(true)
    expect(JSON.parse(n.actions[0].body)).toEqual({ alertId: 'alert-1', token: 'TOKEN-SECRETO', action: 'pause' })
    expect(JSON.parse(n.actions[1].body)).toEqual({ alertId: 'alert-1', token: 'TOKEN-SECRETO', action: 'ignore' })
    expect(JSON.stringify([t.log.info.mock.calls, t.log.warn.mock.calls])).not.toContain('TOKEN-SECRETO')
  })

  it('canPause = false: sem o botão "Pausar agora"', async () => {
    const t = setup()
    await t.alerts.open({ ...input, autoPauseMin: 0, canPause: false })
    await t.alerts.flush()
    expect(t.ntfy.notify.mock.calls[0][0].actions!.map((a) => a.label)).toEqual(['Está tudo bem'])
  })

  it('autoPauseMin = 0 não promete pausa', async () => {
    const t = setup()
    await t.alerts.open({ ...input, autoPauseMin: 0 })
    await t.alerts.flush()
    expect(t.ntfy.notify.mock.calls[0][0].message).toBe('Score 0,52 · a.gcode')
  })

  it('sem rede na nuvem: não lança e ainda tenta o ntfy', async () => {
    const t = setup()
    t.cloud.uploadAlertSnapshot.mockRejectedValue(new Error('offline'))
    t.cloud.insertAlert.mockRejectedValue(new Error('offline'))
    t.ntfy.notify.mockRejectedValue(new Error('offline'))
    await expect(t.alerts.open(input)).resolves.toEqual({ id: 'alert-1' })
    await t.alerts.flush()
    expect(t.ntfy.notify).toHaveBeenCalled()
    expect(t.log.warn).toHaveBeenCalledWith(expect.stringContaining('ntfy falhou'))
  })

  it('insertAlert falhou: ntfy sai SEM botões e com o aviso de sem nuvem', async () => {
    const t = setup()
    t.cloud.insertAlert.mockRejectedValue(new Error('offline'))
    await t.alerts.open(input)
    await t.alerts.flush()
    const n = t.ntfy.notify.mock.calls[0][0]
    expect(n.actions).toBeUndefined()
    expect(n.message).toBe(`Score 0,52 · a.gcode · pausarei em 5 min se você não responder · ${NO_CLOUD_NOTE}`)
    expect(NO_CLOUD_NOTE).toBe('(sem conexão com a nuvem: responda pelo app quando voltar)')
    expect(JSON.stringify(n)).not.toContain('TOKEN-SECRETO')
  })

  it('não espera o ntfy: open resolve mesmo com o ntfy pendurado', async () => {
    const t = setup()
    let release!: () => void
    t.ntfy.notify.mockImplementation(() => new Promise<void>((r) => (release = r)))
    await expect(t.alerts.open(input)).resolves.toEqual({ id: 'alert-1' })
    expect(t.ntfy.notify).toHaveBeenCalled()
    release()
    await t.alerts.flush()
  })

  it('sem tópico: não notifica', async () => {
    const t = setup(null)
    await t.alerts.open(input)
    expect(t.ntfy.notify).not.toHaveBeenCalled()
    expect(t.cloud.insertAlert).toHaveBeenCalled()
  })
})

describe('alerts.status/mark/notifyAutoPaused', () => {
  it('status devolve null em erro; mark engole o erro', async () => {
    const t = setup()
    t.cloud.getAlertStatus.mockRejectedValue(new Error('x'))
    t.cloud.updateAlert.mockRejectedValue(new Error('x'))
    expect(await t.alerts.status('a')).toBeNull()
    await t.alerts.mark('a', 'resolved', 'agent', ['open'])
    expect(t.log.warn).toHaveBeenCalled()
  })

  it('avisa "Pausei a X" com prioridade 4', async () => {
    const t = setup()
    t.alerts.notifyAutoPaused('Ender')
    await t.alerts.flush()
    expect(t.ntfy.notify).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pausei a Ender', priority: 'high' }))
  })

  it('listOpen converte created_at e devolve null em erro', async () => {
    const t = setup()
    t.cloud.listOpenAlerts.mockResolvedValue([{ id: 'a', created_at: '2026-10-14T10:00:00Z' }])
    expect(await t.alerts.listOpen('p1')).toEqual([{ id: 'a', createdAt: Date.parse('2026-10-14T10:00:00Z') }])
    t.cloud.listOpenAlerts.mockRejectedValue(new Error('x'))
    expect(await t.alerts.listOpen('p1')).toBeNull()
  })
})
