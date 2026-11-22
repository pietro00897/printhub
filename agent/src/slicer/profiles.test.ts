import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findPreset, presetNames, scanProfiles, type ProfilesFs } from './profiles'

// A árvore usa barras `/`; no Windows `join` devolve `\`, então normaliza antes de consultar.
const px = (p: string) => p.replaceAll('\\', '/')

function fakeFs(tree: Record<string, string>): ProfilesFs {
  return {
    readdir: async (p) => {
      const prefix = `${px(p)}/`
      const names = Object.keys(tree).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
      if (names.length === 0) throw new Error('ENOENT')
      return names
    },
    readFile: async (p) => tree[px(p)],
  }
}

describe('scanProfiles', () => {
  const tree = {
    '/pf/machine/n4.json': '{"name":"Neptune 4 Pro 0.4"}',
    '/pf/machine/sem-nome.json': '{"x":1}',
    '/pf/process/020.json': '{"name":"0.20mm Standard"}',
    '/pf/process/quebrado.json': '{nope',
    '/pf/process/leia.txt': 'oi',
    '/pf/filament/pla.json': '{"name":"PLA Genérico"}',
  }

  it('lista nome e arquivo, com fallback para o nome do arquivo', async () => {
    const p = await scanProfiles('/pf', fakeFs(tree))
    expect(p.machine).toEqual([
      { name: 'Neptune 4 Pro 0.4', file: join('/pf', 'machine', 'n4.json') },
      { name: 'sem-nome', file: join('/pf', 'machine', 'sem-nome.json') },
    ])
    expect(p.process).toEqual([{ name: '0.20mm Standard', file: join('/pf', 'process', '020.json') }])
    expect(p.filament).toHaveLength(1)
  })

  it('ignora JSON inválido com um aviso no log', async () => {
    const warns: string[] = []
    await scanProfiles('/pf', fakeFs(tree), { warn: (m) => warns.push(m) })
    expect(warns).toEqual([`Perfil ignorado (JSON inválido): ${join('/pf', 'process', 'quebrado.json')}`])
  })

  it('pasta ausente vira lista vazia', async () => {
    expect(await scanProfiles('/nada', fakeFs({}))).toEqual({ machine: [], process: [], filament: [] })
  })

  it('presetNames e findPreset', async () => {
    const p = await scanProfiles('/pf', fakeFs(tree))
    expect(presetNames(p).process).toEqual(['0.20mm Standard'])
    expect(findPreset(p.filament, 'PLA Genérico').file).toBe(join('/pf', 'filament', 'pla.json'))
    expect(() => findPreset(p.filament, 'ABS')).toThrow('Perfil "ABS" não encontrado neste agente')
  })
})
