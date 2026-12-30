import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { AgentModeProvider } from '../app/agentMode'
import { OnboardingProvider } from '../app/onboarding/OnboardingProvider'
import { db } from '../db/db'
import { repo } from '../db/repo'
import type { Agent } from '../domain/types'
import { seedTestData } from '../test/fixtures'
import { SettingsScreen } from './SettingsScreen'

const agentsMock = vi.hoisted(() => ({ agents: [] as Agent[] }))
vi.mock('../agents/useAgents', () => ({
  useAgents: () => ({ agents: agentsMock.agents, loading: false, error: null, online: true, refresh: async () => {} }),
}))

beforeEach(async () => {
  agentsMock.agents = []
  localStorage.clear()
  await db.delete()
  await db.open()
  await seedTestData(db)
})

const renderSettings = (agents: Agent[]) => render(
  <MemoryRouter>
    <AgentModeProvider userId="u1" load={async () => agents}>
      <OnboardingProvider>
        <SettingsScreen />
      </OnboardingProvider>
    </AgentModeProvider>
  </MemoryRouter>,
)

test('sem agente: Agentes e Notificações ficam recolhidos em "Recursos avançados", no fim', async () => {
  renderSettings([])
  await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  const advanced = screen.getByRole('region', { name: 'Recursos avançados' })
  const details = within(advanced).getByText('Recursos avançados').closest('details')!
  expect(details).not.toHaveAttribute('open')
  expect(within(advanced).getByRole('heading', { name: 'Agentes' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { name: 'Agentes' })).toHaveLength(1)
  // vem depois dos canais de venda
  const canais = screen.getByRole('heading', { name: 'Canais de venda' })
  expect(canais.compareDocumentPosition(advanced) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('com agente: nada fica recolhido', async () => {
  renderSettings([{ id: 'a' } as Agent])
  await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Recursos avançados' })).not.toBeInTheDocument())
  expect(screen.getByRole('heading', { name: 'Agentes' })).toBeInTheDocument()
})

test('"Refazer configuração inicial" abre o assistente', async () => {
  renderSettings([])
  await userEvent.click(await screen.findByRole('button', { name: 'Refazer configuração inicial' }))
  expect(await screen.findByRole('dialog', { name: 'Qual a sua impressora?' })).toBeInTheDocument()
})

test('"Escolher modelo" cadastra a impressora com os valores típicos do modelo', async () => {
  renderSettings([])
  await userEvent.click(await screen.findByRole('button', { name: 'Escolher modelo' }))
  const group = screen.getByRole('group', { name: 'Escolher modelo de impressora' })
  expect(within(group).getByRole('button', { name: 'Adicionar impressora' })).toBeDisabled()
  await userEvent.type(within(group).getByLabelText('Buscar impressora'), 'k1c')
  expect(within(group).getAllByRole('radio')).toHaveLength(1)
  await userEvent.click(within(group).getByRole('radio', { name: /Creality K1C/ }))
  expect(group).toHaveTextContent(/Valores típicos estimados/)
  await userEvent.click(within(group).getByRole('button', { name: 'Adicionar Creality K1C' }))
  const form = await screen.findByRole('form', { name: 'Impressora Creality K1C' })
  expect(within(form).getByLabelText('Potência média (W)')).toHaveValue('150')
  expect(within(form).getByLabelText('Valor de compra')).toHaveValue('4000,00')
  const saved = (await repo.printers.list()).find((p) => p.name === 'Creality K1C')!
  expect(saved).toMatchObject({ powerW: 150, purchaseCents: 400000, lifeHours: 5000, gramsPerHour: 18 })
  expect(saved.ai?.enabled).toBe(false)
  expect(screen.queryByRole('group', { name: 'Escolher modelo de impressora' })).not.toBeInTheDocument()
})
