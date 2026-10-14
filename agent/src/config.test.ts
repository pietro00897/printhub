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
        slicers: { orca: { exe: 'o.exe', profilesDir: 'p' } },
        market: { amazon: false, browser: 'chrome' },
      }),
      'win32',
    )
    expect(cfg.locationId).toBe('casa-a')
    expect(cfg.slicers.orca).toEqual({ exe: 'o.exe', profilesDir: 'p' })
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
})
