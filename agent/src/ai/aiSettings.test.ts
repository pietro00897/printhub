import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAiSettings } from './aiSettings'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup(printers: unknown[], settings: unknown) {
  const fetchRecords = vi.fn(async (kind: string) => (kind === 'printers' ? printers : settings) as never)
  const log = { warn: vi.fn() }
  const s = createAiSettings({ cloud: { fetchRecords }, log })
  return { s, fetchRecords, log }
}

describe('aiSettings', () => {
  it('usa os padrões antes de carregar e para impressoras sem bloco ai', async () => {
    const t = setup([{ id: 'p1', data: { name: 'Ender' } }], [])
    expect(t.s.printer('p1')).toEqual({ name: 'p1', enabled: true, sensitivity: 'media', autoPauseMin: 5 })
    await t.s.refresh()
    expect(t.s.printer('p1')).toEqual({ name: 'Ender', enabled: true, sensitivity: 'media', autoPauseMin: 5 })
    expect(t.s.ntfy()).toBeNull()
  })

  it('lê ai por impressora e o ntfy do settings/singleton', async () => {
    const t = setup(
      [{ id: 'p1', data: { name: 'Ender', ai: { enabled: false, sensitivity: 'alta', autoPauseMin: 0 } } }],
      [{ id: 'singleton', data: { ntfyServer: '', ntfyTopic: ' printhub-x ' } }],
    )
    await t.s.refresh()
    expect(t.s.printer('p1')).toMatchObject({ enabled: false, sensitivity: 'alta', autoPauseMin: 0 })
    expect(t.s.ntfy()).toEqual({ server: 'https://ntfy.sh', topic: 'printhub-x' })
  })

  it('valores inválidos caem no padrão', async () => {
    const t = setup([{ id: 'p1', data: { ai: { sensitivity: 'xx', autoPauseMin: -1 } } }], [])
    await t.s.refresh()
    expect(t.s.printer('p1')).toMatchObject({ sensitivity: 'media', autoPauseMin: 5 })
  })

  it('erro de rede mantém o último valor; recarrega a cada 60 s', async () => {
    const t = setup([{ id: 'p1', data: { ai: { sensitivity: 'baixa' } } }], [])
    t.s.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.s.printer('p1').sensitivity).toBe('baixa')
    t.fetchRecords.mockRejectedValue(new Error('offline'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.fetchRecords).toHaveBeenCalledTimes(4)
    expect(t.s.printer('p1').sensitivity).toBe('baixa')
    expect(t.log.warn).toHaveBeenCalledTimes(1)
    t.s.stop()
  })
})
