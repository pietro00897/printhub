import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import { FilamentsScreen } from '../filaments/FilamentsScreen'
import { SettingsScreen } from '../settings/SettingsScreen'
import { SpoolsTab } from '../stock/SpoolsTab'
import { getDraft } from './drafts'
import { seedTestData } from '../test/fixtures'

vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [], loading: false, error: null, online: true, refresh: async () => {} }) }))

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

// "Trocar de aba" = desmontar a tela e montar de novo.
test('Config: custos digitados sobrevivem à troca de aba; salvar limpa', async () => {
  const first = render(<SettingsScreen />)
  const tarifa = await screen.findByLabelText('Tarifa de energia (R$/kWh)')
  await userEvent.clear(tarifa)
  await userEvent.type(tarifa, '1,10')
  first.unmount()
  render(<SettingsScreen />)
  expect(await screen.findByLabelText('Tarifa de energia (R$/kWh)')).toHaveValue('1,10')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(110))
  expect(getDraft('settings:cost')).toBeNull()
})

test('Config: nome da impressora e senha — só o primeiro vira rascunho', async () => {
  const first = render(<SettingsScreen changePassword={async () => {}} />)
  const nome = await screen.findByDisplayValue('Flashforge AD5X')
  await userEvent.type(nome, ' nova')
  await userEvent.type(screen.getByLabelText('Nova senha'), 'segredo123')
  first.unmount()
  render(<SettingsScreen changePassword={async () => {}} />)
  expect(await screen.findByDisplayValue('Flashforge AD5X nova')).toBeInTheDocument()
  expect(screen.getByLabelText('Nova senha')).toHaveValue('')
  expect(JSON.stringify(Object.entries(localStorage))).not.toContain('segredo123')
})

test('Config: Descartar volta ao que está salvo', async () => {
  const first = render(<SettingsScreen />)
  const nome = await screen.findByLabelText('Nome no orçamento')
  await userEvent.type(nome, 'Oficina')
  first.unmount()
  const { flushDraft } = await import('./drafts')
  flushDraft('settings:pdf-header')
  const { resetDraftsForTest } = await import('./drafts')
  resetDraftsForTest({ keepStorage: true })
  render(<SettingsScreen />)
  expect(await screen.findByDisplayValue(/Oficina/)).toBeInTheDocument()
  await userEvent.click(screen.getAllByRole('button', { name: 'Descartar' })[0])
  expect(screen.getByLabelText('Nome no orçamento')).not.toHaveValue(expect.stringContaining('Oficina'))
  expect(getDraft('settings:pdf-header')).toBeNull()
})

test('Estoque: novo rolo aberto e preenchido sobrevive à troca de aba; cancelar limpa', async () => {
  const first = render(<MemoryRouter><SpoolsTab /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: 'Novo rolo' }))
  await userEvent.type(screen.getByLabelText('Notas'), 'comprado na feira')
  first.unmount()
  render(<MemoryRouter><SpoolsTab /></MemoryRouter>)
  expect(await screen.findByLabelText('Notas')).toHaveValue('comprado na feira')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(getDraft('spool:new')).toBeNull()
  expect(getDraft('spool:new:open')).toBeNull()
  expect(screen.queryByLabelText('Notas')).toBeNull()
})

test('Estoque: salvar o novo rolo limpa o rascunho', async () => {
  const first = render(<MemoryRouter><SpoolsTab /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: 'Novo rolo' }))
  await userEvent.type(screen.getByLabelText('Notas'), 'x')
  first.unmount()
  render(<MemoryRouter><SpoolsTab /></MemoryRouter>)
  await userEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect((await repo.spools.list()).length).toBe(1))
  await waitFor(() => expect(getDraft('spool:new')).toBeNull())
  expect(getDraft('spool:new:open')).toBeNull()
})

test('Filamento: formulário novo aberto sobrevive à troca de aba; salvar limpa', async () => {
  const first = render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  // preço é obrigatório (maior que zero)
  await userEvent.clear(screen.getByLabelText('Preço pago'))
  await userEvent.type(screen.getByLabelText('Preço pago'), '99,90')
  first.unmount()
  render(<FilamentsScreen />)
  expect(await screen.findByLabelText('Marca')).toHaveValue('Voolt')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByText(/\(Voolt\)/)).toBeInTheDocument()
  expect(screen.queryByLabelText('Marca')).toBeNull()
  expect(getDraft('filament:new')).toBeNull()
  expect(getDraft('filament:open')).toBeNull()
})

test('Filamento: descartar (Cancelar) limpa', async () => {
  const first = render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  first.unmount()
  render(<FilamentsScreen />)
  await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
  expect(getDraft('filament:new')).toBeNull()
  render(<FilamentsScreen />)
  expect(screen.getAllByRole('button', { name: 'Novo filamento' }).length).toBeGreaterThan(0)
})
