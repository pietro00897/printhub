import { describe, expect, it } from 'vitest'
import { parseArgs } from './main'

describe('parseArgs', () => {
  it('usa os padrões por plataforma', () => {
    expect(parseArgs([], 'win32', 'C:\\agent').configPath).toMatch(/agent\.json$/)
    expect(parseArgs([], 'linux').configPath).toBe('/etc/printhub-agent.json')
  })
  it('lê as flags', () => {
    expect(parseArgs(['--headless', '--login', '--config', 'x.json'], 'linux')).toEqual({
      headless: true,
      login: true,
      configPath: 'x.json',
    })
  })
  it('rejeita argumento desconhecido', () => {
    expect(() => parseArgs(['--foo'])).toThrow('desconhecido')
  })
})
