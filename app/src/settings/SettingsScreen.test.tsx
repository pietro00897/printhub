import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SETTINGS_ID, ensureSeeds } from '../db/seeds'
import { SettingsScreen } from './SettingsScreen'

beforeEach(async () => {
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
