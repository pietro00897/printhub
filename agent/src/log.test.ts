import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createLogger, logFileName, pruneLogs } from './log'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ph-log-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('createLogger', () => {
  it('grava no arquivo do dia e no console', () => {
    const lines: string[] = []
    const now = new Date(2026, 9, 14, 10, 0, 0)
    const log = createLogger(dir, () => now, (l) => lines.push(l))
    log.info('olá')
    log.warn('atenção')
    log.error('falhou')
    const file = join(dir, 'agent-2026-10-14.log')
    const content = readFileSync(file, 'utf8').trim().split('\n')
    expect(content).toHaveLength(3)
    expect(content[0]).toContain('[INFO] olá')
    expect(content[1]).toContain('[WARN] atenção')
    expect(content[2]).toContain('[ERRO] falhou')
    expect(lines).toEqual(content)
  })

  it('nomeia o arquivo com a data local', () => {
    expect(logFileName(new Date(2026, 0, 5))).toBe('agent-2026-01-05.log')
  })
})

describe('pruneLogs', () => {
  it('apaga só os logs com mais de 7 dias', () => {
    const now = new Date(2026, 9, 14, 12, 0, 0)
    const make = (name: string, daysAgo: number) => {
      const p = join(dir, name)
      writeFileSync(p, 'x')
      const t = new Date(now.getTime() - daysAgo * 86_400_000)
      utimesSync(p, t, t)
    }
    make('agent-2026-10-01.log', 13)
    make('agent-2026-10-05.log', 9)
    make('agent-2026-10-12.log', 2)
    make('outro.txt', 30)
    expect(pruneLogs(dir, now)).toBe(2)
    expect(readdirSync(dir).sort()).toEqual(['agent-2026-10-12.log', 'outro.txt'])
  })
})
