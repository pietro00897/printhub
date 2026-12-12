import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WatchFolderConfig } from '../config'
import { createFolderSync, type FolderSyncFs } from './folderSync'

const local: WatchFolderConfig[] = [{ path: 'C:\\local', source: 'folder', recursive: false, extensions: ['.3mf'], logDir: null }]
const env = { TEMP: 'C:\\Temp' }

let files: Record<string, string>
let fetchWatchFolders: ReturnType<typeof vi.fn>
let publish: ReturnType<typeof vi.fn>
let apply: ReturnType<typeof vi.fn<(folders: WatchFolderConfig[]) => Promise<void>>>
let log: { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }

const fs: FolderSyncFs = {
  readFile: async (p) => {
    if (files[p] === undefined) throw new Error('ENOENT')
    return files[p]
  },
  writeFile: async (p, d) => {
    files[p] = d
  },
}

function make() {
  return createFolderSync({
    local,
    cloud: { fetchWatchFolders, publishWatchFoldersActive: publish } as never,
    cacheFile: '/b/watch-folders.json',
    apply,
    log: log as never,
    platform: 'win32',
    env,
    home: 'C:\\Users\\p',
    fs,
    exists: () => true,
  })
}

const got = (watchFolders: unknown | null, updatedAt: string | null = null) => ({ watchFolders, updatedAt })
const logged = (m: ReturnType<typeof vi.fn>): string[] => m.mock.calls.map((c) => String(c[0]))

beforeEach(() => {
  files = {}
  fetchWatchFolders = vi.fn(async () => got(null))
  publish = vi.fn(async () => {})
  apply = vi.fn<(folders: WatchFolderConfig[]) => Promise<void>>(async () => {})
  log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
})

describe('createFolderSync', () => {
  it('sem nada na nuvem (null) vale o agent.json/padrão, e publica o ativo', async () => {
    await make().tick()
    expect(apply).toHaveBeenCalledWith(local)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(publish.mock.calls[0][0]).toEqual([expect.objectContaining({ path: 'C:\\local', resolvedPath: 'C:\\local', status: 'ok' })])
    expect(logged(log.info).join('\n')).toMatch(/Pastas vigiadas aplicadas \(origem: configuração local\)/)
  })

  it('nuvem não nula vence o agent.json (inclusive lista vazia)', async () => {
    fetchWatchFolders = vi.fn(async () => got([{ path: 'D:\\nuvem', source: 'folder' }]))
    await make().tick()
    expect(apply.mock.calls[0][0].map((f: WatchFolderConfig) => f.path)).toEqual(['D:\\nuvem'])
    expect(logged(log.info).join('\n')).toMatch(/origem: nuvem/)

    apply.mockClear()
    fetchWatchFolders = vi.fn(async () => got([]))
    const s = make()
    await s.tick()
    expect(apply).toHaveBeenCalledWith([])
  })

  it('só reaplica quando o resultado muda', async () => {
    const s = make()
    fetchWatchFolders.mockResolvedValue(got([{ path: 'D:\\a', source: 'folder' }]))
    await s.tick()
    await s.tick()
    await s.tick()
    expect(apply).toHaveBeenCalledTimes(1)
    expect(publish).toHaveBeenCalledTimes(1)
    fetchWatchFolders.mockResolvedValue(got([{ path: 'D:\\a', source: 'folder' }, { path: 'D:\\b', source: 'folder' }]))
    await s.tick()
    expect(apply).toHaveBeenCalledTimes(2)
    expect(publish).toHaveBeenCalledTimes(2)
    // a nuvem voltou a null: volta para o local
    fetchWatchFolders.mockResolvedValue(got(null))
    await s.tick()
    expect(apply).toHaveBeenCalledTimes(3)
    expect(apply).toHaveBeenLastCalledWith(local)
  })

  it('pasta recusada vai para o ativo com status error e motivo, e a boa segue', async () => {
    fetchWatchFolders.mockResolvedValue(got([{ path: '\\\\srv\\x', source: 'folder' }, { path: 'D:\\ok', source: 'folder' }]))
    await make().tick()
    expect(apply.mock.calls[0][0].map((f: WatchFolderConfig) => f.path)).toEqual(['D:\\ok'])
    const active = publish.mock.calls[0][0]
    expect(active[0]).toMatchObject({ status: 'error', resolvedPath: null })
    expect(active[0].message).toMatch(/rede/)
    expect(logged(log.warn).join('\n')).toMatch(/recusada: o caminho é caminho de rede/)
  })

  it('lista inteira recusada (mais de 20): loga o motivo e vale a config local', async () => {
    fetchWatchFolders.mockResolvedValue(got(Array.from({ length: 21 }, (_v, i) => ({ path: `D:\\p${i}`, source: 'folder' }))))
    await make().tick()
    expect(apply).toHaveBeenCalledWith(local)
    expect(logged(log.warn).join('\n')).toMatch(/recusadas por inteiro: a lista da nuvem tem 21 pastas/)
  })

  it('guarda o último valor da nuvem em cache e inicia offline com ele', async () => {
    fetchWatchFolders.mockResolvedValue(got([{ path: 'D:\\nuvem', source: 'folder' }]))
    await make().tick()
    expect(JSON.parse(files['/b/watch-folders.json'])).toEqual({ watchFolders: [{ path: 'D:\\nuvem', source: 'folder' }] })

    apply.mockClear()
    fetchWatchFolders = vi.fn(async () => {
      throw new Error('sem rede')
    })
    await make().tick()
    expect(apply.mock.calls[0][0].map((f: WatchFolderConfig) => f.path)).toEqual(['D:\\nuvem'])
    expect(logged(log.info).join('\n')).toMatch(/Sem internet/)
  })

  it('cache com null (a nuvem estava no padrão) leva ao local; sem cache e sem rede também', async () => {
    fetchWatchFolders.mockResolvedValue(got(null))
    await make().tick()
    expect(JSON.parse(files['/b/watch-folders.json'])).toEqual({ watchFolders: null })
    apply.mockClear()
    fetchWatchFolders = vi.fn(async () => {
      throw new Error('sem rede')
    })
    await make().tick()
    expect(apply).toHaveBeenCalledWith(local)

    files = {}
    apply.mockClear()
    await make().tick()
    expect(apply).toHaveBeenCalledWith(local)
  })

  it('erro de rede depois de aplicado mantém o atual e loga uma vez só', async () => {
    const s = make()
    fetchWatchFolders.mockResolvedValue(got([{ path: 'D:\\a', source: 'folder' }]))
    await s.tick()
    fetchWatchFolders.mockRejectedValue(new Error('timeout'))
    await s.tick()
    await s.tick()
    await s.tick()
    expect(apply).toHaveBeenCalledTimes(1)
    expect(log.warn).toHaveBeenCalledTimes(1)
    expect(logged(log.warn)[0]).toMatch(/mantenho as atuais/)
    // voltou: avisa e segue
    fetchWatchFolders.mockResolvedValue(got([{ path: 'D:\\a', source: 'folder' }]))
    await s.tick()
    expect(logged(log.info).join('\n')).toMatch(/Voltei a ler/)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('falha ao aplicar ou publicar nunca lança; tenta de novo no próximo ciclo', async () => {
    const s = make()
    apply.mockRejectedValueOnce(new Error('disco cheio'))
    await expect(s.tick()).resolves.toBeUndefined()
    expect(logged(log.error).join('\n')).toMatch(/Não consegui aplicar/)
    expect(publish).not.toHaveBeenCalled()
    await s.tick()
    expect(apply).toHaveBeenCalledTimes(2)

    publish.mockRejectedValueOnce(new Error('rede'))
    fetchWatchFolders.mockResolvedValue(got([{ path: 'D:\\x', source: 'folder' }]))
    await expect(s.tick()).resolves.toBeUndefined()
    const before = publish.mock.calls.length
    await s.tick()
    expect(publish.mock.calls.length).toBe(before + 1)
  })

  it('pasta que ainda não existe aparece como missing, sem recusar', async () => {
    const s = createFolderSync({
      local,
      cloud: { fetchWatchFolders: async () => [{ path: 'D:\\falta', source: 'folder' }], publishWatchFoldersActive: publish } as never,
      cacheFile: '/b/c.json',
      apply,
      log: log as never,
      platform: 'win32',
      env,
      home: 'C:\\Users\\p',
      fs,
      exists: () => false,
    })
    await s.tick()
    expect(publish.mock.calls[0][0][0]).toMatchObject({ status: 'missing' })
    expect(apply.mock.calls[0][0]).toHaveLength(1)
  })

  it('o app salvou o mesmo conteúdo (updated_at maior): republica o ativo, sem reaplicar', async () => {
    const s = make()
    const list = [{ path: 'D:/a', source: 'folder' }]
    fetchWatchFolders.mockResolvedValue(got(list, '2026-12-01T10:00:00Z'))
    await s.tick()
    await s.tick()
    expect(publish).toHaveBeenCalledTimes(1)
    fetchWatchFolders.mockResolvedValue(got(list, '2026-12-01T10:05:00Z'))
    await s.tick()
    expect(publish).toHaveBeenCalledTimes(2)
    expect(apply).toHaveBeenCalledTimes(1)
    await s.tick()
    expect(publish).toHaveBeenCalledTimes(2)
  })

  it('restaurar o padrão com a nuvem já null (updated_at maior) também republica', async () => {
    const s = make()
    fetchWatchFolders.mockResolvedValue(got(null, '2026-12-01T10:00:00Z'))
    await s.tick()
    fetchWatchFolders.mockResolvedValue(got(null, '2026-12-01T10:09:00Z'))
    await s.tick()
    expect(publish).toHaveBeenCalledTimes(2)
    expect(apply).toHaveBeenCalledTimes(1)
  })

  it('erro de apply repetido loga uma vez; mensagem nova ou depois de sucesso loga de novo', async () => {
    const s = make()
    apply.mockRejectedValueOnce(new Error('a')).mockRejectedValueOnce(new Error('a')).mockRejectedValueOnce(new Error('b'))
    await s.tick()
    await s.tick()
    expect(log.error).toHaveBeenCalledTimes(1)
    await s.tick()
    expect(log.error).toHaveBeenCalledTimes(2)
    await s.tick() // sucesso
    fetchWatchFolders.mockResolvedValue(got([{ path: 'D:/z', source: 'folder' }]))
    apply.mockRejectedValueOnce(new Error('b'))
    await s.tick()
    expect(log.error).toHaveBeenCalledTimes(3)
  })

  it('stop espera a checagem em andamento e impede apply depois dele', async () => {
    let release!: () => void
    fetchWatchFolders.mockImplementation(() => new Promise((r) => { release = () => r(got([{ path: 'D:/a', source: 'folder' }])) }))
    const s = make()
    const t = s.tick()
    await Promise.resolve()
    const st = s.stop()
    release()
    await st
    await t
    expect(apply).not.toHaveBeenCalled()
    expect(publish).not.toHaveBeenCalled()
    await s.tick()
    expect(fetchWatchFolders).toHaveBeenCalledTimes(1)
  })

  it('start agenda a checagem periódica e stop encerra', async () => {
    vi.useFakeTimers()
    try {
      const s = createFolderSync({ local, cloud: { fetchWatchFolders, publishWatchFoldersActive: publish } as never, cacheFile: '/b/c.json', apply, log: log as never, platform: 'win32', env, home: 'x', fs, exists: () => true, intervalMs: 60_000 })
      s.start()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(fetchWatchFolders).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(120_000)
      expect(fetchWatchFolders).toHaveBeenCalledTimes(3)
      await s.stop()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(fetchWatchFolders).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
