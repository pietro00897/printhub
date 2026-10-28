import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SETTINGS_ID, ensureSeeds } from '../db/seeds'
import type { Agent } from '../domain/types'
import { SettingsScreen } from './SettingsScreen'

const agentsMock = vi.hoisted(() => ({ agents: [] as Agent[] }))
vi.mock('../agents/useAgents', () => ({
  useAgents: () => ({ agents: agentsMock.agents, loading: false, error: null, online: true, refresh: async () => {} }),
}))

beforeEach(async () => {
  agentsMock.agents = []
  await db.delete()
  await db.open()
  await ensureSeeds(db)
})

test('salva a tarifa de energia', async () => {
  render(<SettingsScreen />)
  const tarifa = await screen.findByLabelText('Tarifa de energia (R$/kWh)')
  await userEvent.clear(tarifa)
  await userEvent.type(tarifa, '1,10')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await vi.waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(110))
})

test('lista impressoras e canais iniciais e chama sair', async () => {
  const onLogout = vi.fn()
  render(<SettingsScreen onLogout={onLogout} />)
  expect(await screen.findByDisplayValue('Flashforge AD5X')).toBeInTheDocument()
  expect(screen.getByDisplayValue('Mercado Livre (Clássico)')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  expect(onLogout).toHaveBeenCalled()
})

test('mostra o título da página', async () => {
  render(<SettingsScreen />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Configurações' })).toBeInTheDocument()
})

test('Enter no campo de dinheiro salva o valor digitado', async () => {
  render(<SettingsScreen />)
  const tarifa = await screen.findByLabelText('Tarifa de energia (R$/kWh)')
  await userEvent.clear(tarifa)
  await userEvent.type(tarifa, '1,10{Enter}')
  await vi.waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(110))
})

const orcaAgent: Agent = {
  id: 'a1', name: 'PC Casa A', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca'],
  presets: { orca: { machine: ['Neptune 4 Pro 0.4'], process: ['0.20mm Standard'], filament: ['PLA Genérico'] } },
  paused: false, lastSeen: null, createdAt: '',
}

test('impressora mostra o fatiador padrão pelo nome', async () => {
  render(<SettingsScreen />)
  const ad5x = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  expect(within(ad5x).getByLabelText('Fatiador')).toHaveValue('orca-flashforge')
  const neptune = screen.getByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
  expect(within(neptune).getByLabelText('Fatiador')).toHaveValue('orca')
})

test('perfis padrão: texto livre sem agentes', async () => {
  render(<SettingsScreen />)
  const neptune = await screen.findByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
  await userEvent.type(within(neptune).getByLabelText('Perfil de máquina'), 'Meu perfil')
  await userEvent.click(within(neptune).getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => expect((await repo.printers.get('seed-printer-n4pro'))?.slicePresets?.machine).toBe('Meu perfil'))
})

test('perfis padrão: opções vêm dos agentes para o fatiador e o salvo é persistido', async () => {
  agentsMock.agents = [orcaAgent]
  render(<SettingsScreen />)
  const neptune = await screen.findByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
  await userEvent.selectOptions(within(neptune).getByLabelText('Perfil de processo'), '0.20mm Standard')
  await userEvent.click(within(neptune).getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => {
    const saved = await repo.printers.get('seed-printer-n4pro')
    expect(saved?.slicePresets?.process).toBe('0.20mm Standard')
    expect(saved?.slicer).toBe('orca')
  })
  const ad5x = screen.getByRole('form', { name: 'Impressora Flashforge AD5X' })
  expect(within(ad5x).getByLabelText('Perfil de processo').tagName).toBe('INPUT')
})

test('salva as opções de IA da impressora', async () => {
  render(<SettingsScreen />)
  const form = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  const toggle = within(form).getByLabelText('IA de falhas')
  expect(toggle).toBeChecked()
  await userEvent.click(toggle)
  await userEvent.selectOptions(within(form).getByLabelText('Sensibilidade da IA'), 'alta')
  const min = within(form).getByLabelText('Pausar sozinho após (min)')
  await userEvent.clear(min)
  await userEvent.type(min, '0')
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => {
    const p = (await repo.printers.list()).find((x) => x.name === 'Flashforge AD5X')
    expect(p?.ai).toEqual({ enabled: false, sensitivity: 'alta', autoPauseMin: 0 })
  })
})

test('mostra a seção Notificações', async () => {
  render(<SettingsScreen />)
  expect(await screen.findByRole('heading', { name: 'Notificações' })).toBeInTheDocument()
})

test('escolher o estilo do PDF grava pdfStyle nas settings', async () => {
  render(<SettingsScreen />)
  await userEvent.click(await screen.findByRole('button', { name: /Vitrine/ }))
  await vi.waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.pdfStyle).toBe('vitrine'))
  expect(screen.getByRole('button', { name: /Vitrine/ })).toHaveAttribute('aria-pressed', 'true')
})
