import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import { SettingsScreen } from './SettingsScreen'
import { seedTestData } from '../test/fixtures'

vi.mock('../agents/useAgents', () => ({
  useAgents: () => ({ agents: [], loading: false, error: null, online: true, refresh: async () => {} }),
}))

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('Custos: preço mínimo por pedido começa em 0 (desligado) e salva', async () => {
  render(<SettingsScreen />)
  const min = await screen.findByLabelText('Preço mínimo por pedido')
  expect(min).toHaveValue('0,00')
  await userEvent.clear(min)
  await userEvent.type(min, '15,00')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.minOrderCents).toBe(1500))
})

test('Custos: ajuda curta em Falhas e Margem', async () => {
  render(<SettingsScreen />)
  expect(await screen.findByText('Falhas 10% = de cada 10 peças, 1 dá errado e você imprime de novo.')).toBeInTheDocument()
  expect(screen.getByText('Margem 60% = o lucro é 60% do custo.')).toBeInTheDocument()
  expect(screen.getByLabelText('Taxa de falha (%)')).toHaveAccessibleDescription('Falhas 10% = de cada 10 peças, 1 dá errado e você imprime de novo.')
})

test('#88: Orçamentos antigos começa em Nunca e salva o prazo na hora', async () => {
  render(<SettingsScreen />)
  const select = await screen.findByLabelText('Apagar sozinho')
  expect(select).toHaveValue('0')
  await userEvent.selectOptions(select, '90')
  expect(await screen.findByText('Escolha salva.')).toBeInTheDocument()
  expect((await repo.settings.get(SETTINGS_ID))?.quoteCleanupDays).toBe(90)
})
