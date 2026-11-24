import { describe, expect, it } from 'vitest'
import { loadConfig } from './config'

const base = { name: 'PC Casa A', supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' }
const fsWith = (content: unknown) => ({
  readFile: async () => (typeof content === 'string' ? content : JSON.stringify(content)),
})

describe('loadConfig', () => {
  it('aplica os padrões no Windows', async () => {
    const cfg = await loadConfig('agent.json', fsWith(base), 'win32')
    expect(cfg.market).toEqual({ amazon: true, shopee: true, browser: 'msedge' })
    expect(cfg.slicers).toEqual({})
    expect(cfg.locationId).toBeNull()
  })

  it('usa chromium no Linux', async () => {
    const cfg = await loadConfig('agent.json', fsWith(base), 'linux')
    expect(cfg.market.browser).toBe('chromium')
  })

  it('respeita os valores informados', async () => {
    const cfg = await loadConfig(
      'agent.json',
      fsWith({
        ...base,
        locationId: 'casa-a',
        slicers: { orca: { exe: 'o.exe', profilesDir: 'p' }, 'orca-flashforge': { exe: 'f.exe', profilesDir: 'q', dataDir: 'd' } },
        market: { amazon: false, browser: 'chrome' },
      }),
      'win32',
    )
    expect(cfg.locationId).toBe('casa-a')
    expect(cfg.slicers.orca).toEqual({ exe: 'o.exe', profilesDir: 'p', dataDir: null })
    expect(cfg.slicers['orca-flashforge']?.dataDir).toBe('d')
    expect(cfg.market).toEqual({ amazon: false, shopee: true, browser: 'chrome' })
  })

  it.each(['name', 'supabaseUrl', 'supabaseAnonKey'])('exige o campo %s', async (field) => {
    const { [field]: _removed, ...rest } = base as Record<string, string>
    await expect(loadConfig('a.json', fsWith(rest))).rejects.toThrow(`"${field}" é obrigatório`)
  })

  it('rejeita tipos errados dizendo o campo', async () => {
    await expect(loadConfig('a.json', fsWith({ ...base, name: 3 }))).rejects.toThrow('"name"')
    await expect(loadConfig('a.json', fsWith({ ...base, market: { amazon: 'sim' } }))).rejects.toThrow('"market.amazon"')
    await expect(loadConfig('a.json', fsWith({ ...base, market: { browser: 'ie' } }))).rejects.toThrow('"market.browser"')
    await expect(
      loadConfig('a.json', fsWith({ ...base, slicers: { orca: { exe: 'x' } } })),
    ).rejects.toThrow('"slicers.orca.profilesDir"')
    for (const dataDir of ['', '  ', 3]) {
      await expect(
        loadConfig('a.json', fsWith({ ...base, slicers: { orca: { exe: 'x', profilesDir: 'p', dataDir } } })),
      ).rejects.toThrow('"slicers.orca.dataDir"')
    }
  })

  it('falha com JSON inválido ou arquivo ausente', async () => {
    await expect(loadConfig('a.json', fsWith('{oops'))).rejects.toThrow('JSON válido')
    await expect(
      loadConfig('a.json', {
        readFile: async () => {
          throw new Error('ENOENT')
        },
      }),
    ).rejects.toThrow('Não consegui ler')
  })

  describe('printers', () => {
    const load = (printers: unknown) => loadConfig('a.json', fsWith({ ...base, printers }))

    it('padrão é lista vazia', async () => {
      expect((await loadConfig('a.json', fsWith(base))).printers).toEqual([])
    })

    it('aceita moonraker e flashforge com padrões', async () => {
      const cfg = await load([
        { printerId: 'p1', driver: 'moonraker', host: '192.168.0.60', apiKey: 'k' },
        { printerId: 'p2', driver: 'flashforge', host: '192.168.0.50', serialNumber: 'SN', checkCode: 'CC' },
      ])
      expect(cfg.printers[0]).toMatchObject({
        printerId: 'p1',
        driver: 'moonraker',
        apiKey: 'k',
        camera: { snapshotUrl: null, streamUrl: null },
        lightGcode: { on: 'SET_LED LED=chamber_light WHITE=1', off: 'SET_LED LED=chamber_light WHITE=0' },
      })
      expect(cfg.printers[1]).toEqual({ printerId: 'p2', driver: 'flashforge', host: '192.168.0.50', serialNumber: 'SN', checkCode: 'CC' })
    })

    it('aceita flashforge-readonly só com printerId e host', async () => {
      const cfg = await load([{ printerId: 'p3', driver: 'flashforge-readonly', host: '192.168.15.31' }])
      expect(cfg.printers[0]).toEqual({ printerId: 'p3', driver: 'flashforge-readonly', host: '192.168.15.31' })
      await expect(load([{ printerId: 'p3', driver: 'flashforge-readonly' }])).rejects.toThrow('"printers[0].host" é obrigatório')
    })

    it.each(['http://192.168.15.31', '192.168.15.31:8899', '192.168.15.31/x', 'a b', '192.168.15.31 '])('flashforge-readonly rejeita host "%s"', async (host) => {
      await expect(load([{ printerId: 'p', driver: 'flashforge-readonly', host }])).rejects.toThrow('printers[0].host')
    })

    it.each(['192.168.15.31', 'ad5x.local', 'ad5x'])('flashforge-readonly aceita host "%s"', async (host) => {
      expect((await load([{ printerId: 'p', driver: 'flashforge-readonly', host }])).printers[0]).toMatchObject({ host })
    })

    it('moonraker aceita discover.hostname, com ou sem host', async () => {
      const cfg = await load([
        { printerId: 'p1', driver: 'moonraker', discover: { hostname: 'mkspi' } },
        { printerId: 'p2', driver: 'moonraker', host: '192.168.3.20', discover: { hostname: 'mkspi' } },
        { printerId: 'p3', driver: 'moonraker', host: '192.168.3.21' },
      ])
      expect(cfg.printers[0]).toMatchObject({ host: null, discover: { hostname: 'mkspi' } })
      expect(cfg.printers[1]).toMatchObject({ host: '192.168.3.20', discover: { hostname: 'mkspi' } })
      expect(cfg.printers[2]).toMatchObject({ host: '192.168.3.21', discover: null })
    })

    it('moonraker rejeita discover inválido e a falta de host e de discover', async () => {
      await expect(load([{ printerId: 'p', driver: 'moonraker' }])).rejects.toThrow('"printers[0].host" é obrigatório')
      await expect(load([{ printerId: 'p', driver: 'moonraker', discover: {} }])).rejects.toThrow('printers[0].discover.hostname')
      await expect(load([{ printerId: 'p', driver: 'moonraker', host: 'h', discover: { hostname: '  ' } }])).rejects.toThrow('printers[0].discover.hostname')
      await expect(load([{ printerId: 'p', driver: 'moonraker', host: 'h', discover: 'mkspi' }])).rejects.toThrow('printers[0].discover')
    })

    it('flashforge continua exigindo host mesmo com discover', async () => {
      await expect(load([{ printerId: 'p', driver: 'flashforge-readonly', discover: { hostname: 'x' } }])).rejects.toThrow('"printers[0].host" é obrigatório')
    })

    it('lightGcode null desliga a luz', async () => {
      const cfg = await load([{ printerId: 'p1', driver: 'moonraker', host: 'h', lightGcode: null }])
      expect((cfg.printers[0] as { lightGcode: unknown }).lightGcode).toBeNull()
    })

    it('rejeita driver inválido, host ausente e credenciais Flashforge ausentes', async () => {
      await expect(load([{ printerId: 'p', driver: 'octoprint', host: 'h' }])).rejects.toThrow('printers[0].driver')
      await expect(load([{ printerId: 'p', driver: 'moonraker' }])).rejects.toThrow('"printers[0].host" é obrigatório')
      await expect(load([{ printerId: 'p', driver: 'flashforge', host: 'h', checkCode: 'c' }])).rejects.toThrow('serialNumber')
      await expect(load([{ printerId: 'p', driver: 'flashforge', host: 'h', serialNumber: 's' }])).rejects.toThrow('checkCode')
      await expect(load('x')).rejects.toThrow('"printers" deve ser uma lista')
    })

    it('rejeita printerId repetido', async () => {
      const p = { printerId: 'p', driver: 'moonraker', host: 'h' }
      await expect(load([p, p])).rejects.toThrow('repetido')
    })
  })

  it('bloco ai: padrões e valores informados', async () => {
    const def = await loadConfig('agent.json', fsWith(base), 'linux')
    expect(def.ai).toMatchObject({ enabled: true, intervalS: 15, modelPath: null, threads: 2 })
    expect(def.ai.modelUrl).toContain('obico.io')
    expect(def.ai.modelSha256).toHaveLength(64)
    const cfg = await loadConfig(
      'agent.json',
      fsWith({ ...base, ai: { enabled: false, intervalS: 30, modelPath: '/m.onnx', modelUrl: 'https://x/m', modelSha256: 'A'.repeat(64), threads: 1 } }),
      'linux',
    )
    expect(cfg.ai).toEqual({ enabled: false, intervalS: 30, modelPath: '/m.onnx', modelUrl: 'https://x/m', modelSha256: 'a'.repeat(64), threads: 1 })
  })

  it('bloco ai: rejeita valores inválidos', async () => {
    await expect(loadConfig('a.json', fsWith({ ...base, ai: { intervalS: 0 } }))).rejects.toThrow('ai.intervalS')
    await expect(loadConfig('a.json', fsWith({ ...base, ai: { modelSha256: 'xyz' } }))).rejects.toThrow('ai.modelSha256')
    await expect(loadConfig('a.json', fsWith({ ...base, ai: 3 }))).rejects.toThrow('"ai"')
  })

  describe('watchFolders', () => {
    it('padrões no Windows: Flash Studio e OrcaSlicer', async () => {
      const cfg = await loadConfig('agent.json', fsWith(base), 'win32')
      expect(cfg.watchFolders).toEqual([
        { path: String.raw`%TEMP%\orca-flashforge\slice`, source: 'flash-studio', recursive: false, extensions: ['.3mf'], logDir: String.raw`%APPDATA%\Orca-Flashforge\log` },
        { path: String.raw`%TEMP%\orcaslicer_model`, source: 'orcaslicer', recursive: true, extensions: ['.gcode'], logDir: null },
      ])
    })

    it('fora do Windows a lista padrão é vazia', async () => {
      expect((await loadConfig('agent.json', fsWith(base), 'linux')).watchFolders).toEqual([])
    })

    it('lista vazia explícita desliga o vigia', async () => {
      expect((await loadConfig('agent.json', fsWith({ ...base, watchFolders: [] }), 'win32')).watchFolders).toEqual([])
    })

    it('aplica os padrões de cada campo e normaliza as extensões', async () => {
      const cfg = await loadConfig('agent.json', fsWith({ ...base, watchFolders: [{ path: 'C:/Downloads' }, { path: 'x', extensions: ['.GCODE'] }] }), 'win32')
      expect(cfg.watchFolders[0]).toEqual({ path: 'C:/Downloads', source: 'folder', recursive: false, extensions: ['.3mf', '.gcode', '.gx'], logDir: null })
      expect(cfg.watchFolders[1].extensions).toEqual(['.gcode'])
    })

    it('rejeita valores inválidos', async () => {
      const bad = (w: unknown) => loadConfig('a.json', fsWith({ ...base, watchFolders: w }), 'win32')
      await expect(bad('x')).rejects.toThrow('"watchFolders"')
      await expect(bad([3])).rejects.toThrow('watchFolders[0]')
      await expect(bad([{}])).rejects.toThrow('watchFolders[0].path')
      await expect(bad([{ path: 'x', source: 'cura' }])).rejects.toThrow('watchFolders[0].source')
      await expect(bad([{ path: 'x', recursive: 'sim' }])).rejects.toThrow('watchFolders[0].recursive')
      await expect(bad([{ path: 'x', extensions: [] }])).rejects.toThrow('watchFolders[0].extensions')
      await expect(bad([{ path: 'x', extensions: ['3mf'] }])).rejects.toThrow('watchFolders[0].extensions[0]')
      await expect(bad([{ path: 'x', logDir: 'y' }])).rejects.toThrow('watchFolders[0].logDir')
    })
  })
})
