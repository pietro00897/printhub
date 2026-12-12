import { expect, test } from 'vitest'
import type { Agent } from '../domain/types'
import { foldersStatus, problemCounts, relTime, summaryText, watchesSliced } from './watchFoldersModel'

const NOW = Date.parse('2026-12-12T12:00:00Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const act = (status: 'ok' | 'missing' | 'error') => ({ path: 'C:\\x', resolvedPath: 'C:\\x', source: 'folder', recursive: false, extensions: ['.3mf'], status })
const agent = (p: Partial<Agent> = {}): Agent => ({
  id: 'a', name: 'PC', locationId: null, platform: 'win32', version: '1', capabilities: [], presets: {}, paused: false,
  lastSeen: ago(1000), createdAt: '', watchFolders: [], watchFoldersActive: [act('ok')], watchFoldersAppliedAt: ago(180_000), watchFoldersUpdatedAt: ago(200_000), ...p,
})

test('relTime', () => {
  expect(relTime(ago(20_000), NOW)).toBe('há 20 s')
  expect(relTime(ago(180_000), NOW)).toBe('há 3 min')
  expect(relTime(ago(2 * 3600_000), NOW)).toBe('há 2 h')
  expect(relTime(ago(3 * 86400_000), NOW)).toBe('há 3 d')
})

test('aplicado, padrão', () => {
  expect(foldersStatus(agent(), true, NOW)).toMatchObject({ state: 'applied', chip: 'Aplicado', text: 'O agente aplicou estas pastas há 3 min.' })
  expect(foldersStatus(agent({ watchFolders: null }), true, NOW)).toMatchObject({ state: 'default', chip: 'Padrão', text: 'O agente usa as pastas padrão. Aplicado há 3 min.' })
})

test('pendente online, offline e pausado (a pausa não impede)', () => {
  const p = agent({ watchFoldersUpdatedAt: ago(1000) })
  expect(foldersStatus(p, true, NOW)).toMatchObject({ state: 'pending', chip: 'Aguardando o agente', text: 'Salvo. O agente aplica em até 1 minuto.' })
  const off = agent({ watchFoldersUpdatedAt: ago(1000), lastSeen: ago(3 * 86400_000) })
  expect(foldersStatus(off, false, NOW).text).toBe('Salvo. O agente aplica quando o notebook ligar (visto há 3 d).')
  expect(foldersStatus(agent({ watchFoldersUpdatedAt: ago(1000), paused: true }), true, NOW).text).toBe('Salvo. O agente aplica em até 1 minuto.')
})

test('sem a versão nova', () => {
  const s = foldersStatus(agent({ watchFoldersActive: [], watchFoldersAppliedAt: null, watchFoldersUpdatedAt: null }), true, NOW)
  expect(s).toMatchObject({ state: 'noinfo', chip: 'Sem informação' })
  expect(s.notice).toBe('Este agente ainda não informa as pastas. Atualize o agente no notebook para ver e mudar as pastas daqui.')
  const saved = foldersStatus(agent({ watchFoldersActive: [], watchFoldersAppliedAt: null }), true, NOW)
  expect(saved.notice).toMatch(/vale depois da atualização/)
})

test('resumo e contagens', () => {
  const a = agent({ watchFoldersActive: [act('ok'), act('error'), act('missing'), act('missing')] })
  expect(problemCounts(a)).toEqual({ missing: 2, error: 1 })
  expect(summaryText(a)).toBe('4 pastas · 1 recusada · 2 não encontradas')
  expect(summaryText(agent({ watchFoldersActive: [] }))).toBe('nenhuma pasta')
})

test('quem procura fatiados', () => {
  expect(watchesSliced(agent())).toBe(true)
  expect(watchesSliced(agent({ platform: 'linux', watchFoldersActive: [], watchFoldersAppliedAt: null }))).toBe(false)
  expect(watchesSliced(agent({ platform: 'linux', capabilities: ['sliced-files'], watchFoldersActive: [], watchFoldersAppliedAt: null }))).toBe(true)
  expect(watchesSliced(agent({ platform: 'linux', watchFoldersActive: [], watchFoldersAppliedAt: ago(1) }))).toBe(true)
})
