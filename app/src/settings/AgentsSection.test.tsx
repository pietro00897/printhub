import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Agent } from '../domain/types'
import { AgentsSection } from './AgentsSection'

const m = vi.hoisted(() => ({
  state: { agents: [] as Agent[], online: true, error: null as string | null },
  refresh: vi.fn(async () => {}),
  setPaused: vi.fn(async () => {}),
  removeAgent: vi.fn(async () => {}),
}))
vi.mock('../agents/useAgents', () => ({
  useAgents: () => ({ ...m.state, loading: false, refresh: m.refresh }),
}))
vi.mock('../agents/agentsClient', async (orig) => ({
  ...(await orig<typeof import('../agents/agentsClient')>()),
  setPaused: m.setPaused,
  removeAgent: m.removeAgent,
}))

const agent = (patch: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'PC Casa A', locationId: null, platform: 'win32', version: '0.1.0', capabilities: ['slice:orca', 'market:amazon'],
  presets: { orca: { machine: ['M'], process: ['P'], filament: ['F'] } },
  paused: false, lastSeen: new Date().toISOString(), createdAt: '', ...patch,
})

beforeEach(() => {
  vi.clearAllMocks()
  m.state = { agents: [], online: true, error: null }
})

test('sem agentes mostra a orientação', () => {
  render(<AgentsSection />)
  expect(screen.getByText('Nenhum agente instalado. Veja agent/README.md.')).toBeInTheDocument()
})

test('offline mostra mensagem em vez da lista', () => {
  m.state.online = false
  render(<AgentsSection />)
  expect(screen.getByText(/Sem internet: os agentes e as pastas/)).toBeInTheDocument()
})

test('lista nome, online, capacidades e perfis', () => {
  m.state.agents = [agent(), agent({ id: 'a2', name: 'Pi', lastSeen: new Date(Date.now() - 600_000).toISOString() })]
  render(<AgentsSection />)
  expect(screen.getByText('PC Casa A')).toBeInTheDocument()
  expect(screen.getByText('Online')).toBeInTheDocument()
  expect(screen.getByText('Offline')).toBeInTheDocument()
  expect(screen.getAllByText(/slice:orca, market:amazon/)).toHaveLength(2)
  expect(screen.getAllByText(/orca: 3 perfis/)).toHaveLength(2)
})

test('Pausar e Retomar', async () => {
  m.state.agents = [agent()]
  const { rerender } = render(<AgentsSection />)
  await userEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  expect(m.setPaused).toHaveBeenCalledWith('a1', true)
  expect(m.refresh).toHaveBeenCalled()
  m.state.agents = [agent({ paused: true })]
  rerender(<AgentsSection />)
  await userEvent.click(screen.getByRole('button', { name: 'Retomar' }))
  expect(m.setPaused).toHaveBeenCalledWith('a1', false)
})

test('Remover pede confirmação', async () => {
  m.state.agents = [agent()]
  render(<AgentsSection />)
  await userEvent.click(screen.getByRole('button', { name: 'Remover' }))
  expect(m.removeAgent).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Remover' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar remoção' }))
  expect(m.removeAgent).toHaveBeenCalledWith('a1')
})
