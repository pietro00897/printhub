import { describe, expect, test } from 'vitest'
import type { Agent, PrinterProfile } from '../domain/types'
import { checkMissingPresets, checkUnknownPreset } from './slicePresetsCheck'

const printer = (slicePresets?: PrinterProfile['slicePresets']): PrinterProfile => ({
  id: 'p1', name: 'Ender 3', powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, slicer: 'orca', slicePresets, updatedAt: '', deleted: false,
})
const agent = (presets: Agent['presets'], patch: Partial<Agent> = {}): Agent => ({
  id: 'a', name: 'A', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca'], presets, paused: false,
  lastSeen: new Date().toISOString(), createdAt: '', ...patch,
})

describe('checkMissingPresets (regra 1)', () => {
  test('sem perfis', () => {
    expect(checkMissingPresets(printer())).toMatchObject({ message: 'A Ender 3 está sem perfis de fatiamento', linkLabel: 'Escolher em Config' })
    expect(checkMissingPresets(printer({ filament: 'F' }))?.message).toBe('A Ender 3 está sem perfis de fatiamento')
  })
  test('só máquina faltando', () => {
    expect(checkMissingPresets(printer({ process: 'P' }))?.message).toBe('A Ender 3 está sem perfil de máquina')
  })
  test('só processo faltando', () => {
    expect(checkMissingPresets(printer({ machine: 'M' }))?.message).toBe('A Ender 3 está sem perfil de processo')
  })
  test('filamento vazio não bloqueia', () => {
    expect(checkMissingPresets(printer({ machine: 'M', process: 'P', filament: '' }))).toBeNull()
  })
})

describe('checkUnknownPreset (regra 4)', () => {
  const full = printer({ machine: 'M', process: 'P', filament: 'F' })
  const list = { orca: { machine: ['M'], process: ['P'], filament: ['F'] } }
  test('tudo na lista não bloqueia', () => {
    expect(checkUnknownPreset(full, [agent(list)])).toBeNull()
  })
  test('perfil fora da lista bloqueia', () => {
    const r = checkUnknownPreset(full, [agent({ orca: { machine: ['X'], process: ['P'], filament: ['F'] } })])
    expect(r).toMatchObject({ message: 'O perfil “M” não está em nenhum agente', linkLabel: 'Trocar em Config' })
    expect(checkUnknownPreset(full, [agent({ orca: { machine: ['M'], process: ['X'] } })])?.message).toBe('O perfil “P” não está em nenhum agente')
    expect(checkUnknownPreset(full, [agent({ orca: { machine: ['M'], process: ['P'], filament: ['Z'] } })])?.message).toBe('O perfil “F” não está em nenhum agente')
  })
  test('lista ausente ou vazia não bloqueia', () => {
    expect(checkUnknownPreset(full, [agent({})])).toBeNull()
    expect(checkUnknownPreset(full, [agent({ orca: { machine: [], process: [], filament: [] } })])).toBeNull()
    expect(checkUnknownPreset(full, [agent({ orca: { machine: ['M'], process: ['P'] } })])).toBeNull()
  })
  test('une as listas de vários agentes capazes', () => {
    const a1 = agent({ orca: { machine: ['M'], process: ['Y'] } })
    const a2 = agent({ orca: { process: ['P'] } })
    expect(checkUnknownPreset(printer({ machine: 'M', process: 'P' }), [a1, a2])).toBeNull()
  })
  test('ignora agentes pausados, antigos ou sem a capacidade', () => {
    const bad = { orca: { machine: ['Q'], process: ['Q'] } }
    const old = new Date(Date.now() - 48 * 3600_000).toISOString()
    expect(checkUnknownPreset(full, [agent(list), agent(bad, { paused: true }), agent(bad, { lastSeen: old }), agent(bad, { capabilities: [] })])).toBeNull()
  })
})
