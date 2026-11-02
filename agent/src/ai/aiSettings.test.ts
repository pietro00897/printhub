import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAiSettings, createFileStore, type SettingsStore } from './aiSettings'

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
    expect(t.s.printer('p1')).toEqual({ name: 'p1', enabled: true, sensitivity: 'media', autoPauseMin: 0 })
    await t.s.refresh()
    expect(t.s.printer('p1')).toEqual({ name: 'Ender', enabled: true, sensitivity: 'media', autoPauseMin: 0 })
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
    expect(t.s.printer('p1')).toMatchObject({ sensitivity: 'media', autoPauseMin: 0 })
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

  it('known() é false até a primeira carga com sucesso', async () => {
    const t = setup([{ id: 'p1', data: {} }], [])
    expect(t.s.known()).toBe(false)
    await t.s.refresh()
    expect(t.s.known()).toBe(true)
  })

  it('nuvem fora do ar e sem arquivo: continua unknown', async () => {
    const t = setup([], [])
    t.fetchRecords.mockRejectedValue(new Error('offline'))
    t.s.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.s.known()).toBe(false)
    t.s.stop()
  })
})

describe('aiSettings: persistência em disco', () => {
  function memStore(initial: string | null = null) {
    const store: SettingsStore & { text: string | null; writes: number } = {
      text: initial,
      writes: 0,
      read: () => store.text,
      write(t) {
        store.text = t
        store.writes++
      },
    }
    return store
  }
  const mk = (store: SettingsStore, fetchRecords: (k: string) => Promise<never>) => {
    const log = { warn: vi.fn(), info: vi.fn() }
    return { s: createAiSettings({ cloud: { fetchRecords } as never, log, store }), log }
  }

  it('grava a última configuração boa e não regrava se nada mudou', async () => {
    const store = memStore()
    const { s } = mk(store, async (k) =>
      (k === 'printers' ? [{ id: 'p1', data: { name: 'Ender', ai: { sensitivity: 'alta', autoPauseMin: 0 } } }] : [{ id: 'singleton', data: { ntfyTopic: 't1' } }]) as never)
    await s.refresh()
    await s.refresh()
    expect(store.writes).toBe(1)
    expect(JSON.parse(store.text!)).toMatchObject({ printers: { p1: { name: 'Ender', sensitivity: 'alta', autoPauseMin: 0 } }, ntfy: { topic: 't1' } })
  })

  it('reinício sem nuvem: carrega do disco e fica known', async () => {
    const store = memStore()
    const a = mk(store, async (k) => (k === 'printers' ? [{ id: 'p1', data: { name: 'Ender', ai: { enabled: false, sensitivity: 'baixa' } } }] : [{ id: 'singleton', data: { ntfyTopic: 't1' } }]) as never)
    await a.s.refresh()
    const b = mk(store, async () => {
      throw new Error('offline')
    })
    expect(b.s.known()).toBe(false)
    b.s.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(b.s.known()).toBe(true)
    expect(b.s.printer('p1')).toEqual({ name: 'Ender', enabled: false, sensitivity: 'baixa', autoPauseMin: 0 })
    expect(b.s.ntfy()).toEqual({ server: 'https://ntfy.sh', topic: 't1' })
    b.s.stop()
  })

  it('arquivo corrompido é ignorado: segue unknown e avisa', async () => {
    for (const bad of ['{nao e json', '[]', '{"printers":5}']) {
      const b = mk(memStore(bad), async () => {
        throw new Error('offline')
      })
      b.s.start()
      await vi.advanceTimersByTimeAsync(0)
      expect(b.s.known()).toBe(false)
      expect(b.log.warn).toHaveBeenCalledWith(expect.stringContaining('ilegível'))
      b.s.stop()
    }
  })

  it('falha ao gravar só avisa', async () => {
    const store = memStore()
    store.write = () => {
      throw new Error('disco cheio')
    }
    const { s, log } = mk(store, async () => [] as never)
    await s.refresh()
    expect(s.known()).toBe(true)
    expect(log.warn).toHaveBeenCalledWith(expect.stringContaining('disco cheio'))
  })

  it('createFileStore: grava atomicamente (sem .tmp sobrando) e lê de volta', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ai-settings-'))
    try {
      const store = createFileStore(join(dir, 'sub', 'ai-settings.json'))
      expect(store.read()).toBeNull()
      store.write('{"a":1}')
      store.write('{"a":2}')
      expect(store.read()).toBe('{"a":2}')
      expect(readdirSync(join(dir, 'sub'))).toEqual(['ai-settings.json'])
      expect(readFileSync(join(dir, 'sub', 'ai-settings.json'), 'utf8')).toBe('{"a":2}')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
