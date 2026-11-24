import { describe, expect, it } from 'vitest'
import type { AgentConfig } from '../config'
import { detectCapabilities, type DetectDeps } from './detect'

const config: AgentConfig = {
  name: 'x',
  locationId: null,
  supabaseUrl: 'u',
  supabaseAnonKey: 'k',
  slicers: {
    orca: { exe: '/o/orca', profilesDir: '/p/orca', dataDir: null },
    'orca-flashforge': { exe: '/f/ff', profilesDir: '/p/ff', dataDir: null },
  },
  market: { amazon: true, shopee: false, browser: 'chromium' },
  printers: [],
  ai: { enabled: true, intervalS: 15, modelPath: null, modelUrl: 'u', modelSha256: 'h', threads: 2 },
  watchFolders: [],
}

function deps(over: Partial<DetectDeps> = {}): { d: DetectDeps; warns: string[]; execs: string[][] } {
  const warns: string[] = []
  const execs: string[][] = []
  const d: DetectDeps = {
    exists: async () => true,
    execFile: async (file, args, t) => {
      execs.push([file, ...args, String(t)])
    },
    scanProfiles: async (dir) => ({
      machine: [{ name: `m-${dir}`, file: 'a' }],
      process: [],
      filament: [{ name: 'PLA', file: 'b' }],
    }),
    browserCheck: async () => true,
    log: { info: () => {}, warn: (m) => warns.push(m) },
    ...over,
  }
  return { d, warns, execs }
}

describe('detectCapabilities', () => {
  it('detecta fatiadores, mercado e presets', async () => {
    const { d, execs } = deps()
    const r = await detectCapabilities(config, d)
    expect(r.capabilities).toEqual(['slice:orca', 'slice-multi:orca', 'slice:orca-flashforge', 'slice-multi:orca-flashforge', 'market:amazon'])
    expect(r.presets.orca).toEqual({ machine: ['m-/p/orca'], process: [], filament: ['PLA'] })
    expect(execs[0]).toEqual(['/o/orca', '--help', '20000'])
  })

  it('pula fatiador cujo exe não existe', async () => {
    const { d, warns } = deps({ exists: async (p) => p !== '/o/orca' })
    const r = await detectCapabilities(config, d)
    expect(r.capabilities).not.toContain('slice:orca')
    expect(r.presets.orca).toBeUndefined()
    expect(warns[0]).toContain('não encontrado')
  })

  it('pula fatiador que falha no --help', async () => {
    const { d } = deps({
      execFile: async (f) => {
        if (f === '/f/ff') throw new Error('timeout')
      },
    })
    expect((await detectCapabilities(config, d)).capabilities).toEqual(['slice:orca', 'slice-multi:orca', 'market:amazon'])
  })

  it('sem navegador, sem capabilities de mercado', async () => {
    const { d, warns } = deps({ browserCheck: async () => false })
    expect((await detectCapabilities(config, d)).capabilities).toEqual(['slice:orca', 'slice-multi:orca', 'slice:orca-flashforge', 'slice-multi:orca-flashforge'])
    expect(warns.some((w) => w.includes('navegador'))).toBe(true)
  })

  it('não testa o navegador se mercado está desligado', async () => {
    let called = false
    const { d } = deps({
      browserCheck: async () => {
        called = true
        return true
      },
    })
    await detectCapabilities({ ...config, slicers: {}, market: { ...config.market, amazon: false } }, d)
    expect(called).toBe(false)
  })
})
