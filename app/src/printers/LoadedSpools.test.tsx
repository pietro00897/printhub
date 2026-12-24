import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import type { Agent, PrinterProfile } from '../domain/types'
import { adjustSpool, createSpools } from '../stock/stockService'
import { LoadedSpools } from './LoadedSpools'
import { marcar } from './loads'
import { seedTestData } from '../test/fixtures'

const prof = (id: string, name: string) => ({ id, name, powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false }) as unknown as PrinterProfile
const agents = [{ id: 'a1', printers: [{ printerId: 'p1', capabilities: ['ifs'] }, { printerId: 'p2', capabilities: [] }] }] as unknown as Agent[]
const PLA = 'seed-filament-pla'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  await db.printers.clear()
  await repo.printers.save(prof('p1', 'Flash'))
  await repo.printers.save(prof('p2', 'Neptune'))
})

const ui = (id: string, name: string, ifs: boolean, locationId: string | null = 'seed-location-casa-a') =>
  render(<MemoryRouter><LoadedSpools printerId={id} printerName={name} ifs={ifs} locationId={locationId} agents={agents} /></MemoryRouter>)

test('Neptune: uma linha Bico; vazio mostra Nenhum rolo marcado e botão Marcar', async () => {
  ui('p2', 'Neptune', false)
  const section = await screen.findByRole('region', { name: 'Rolos carregados' })
  expect(within(section).getByRole('heading', { name: 'Rolo carregado' })).toBeInTheDocument()
  expect(await screen.findByText('Nenhum rolo marcado')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Marcar rolo no bico' })).toBeInTheDocument()
})

test('com ifs: 4 slots', async () => {
  ui('p1', 'Flash', true)
  expect(await screen.findByRole('button', { name: 'Marcar rolo no slot 4' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Rolos carregados' })).toBeInTheDocument()
  expect(screen.getAllByText('Nenhum rolo marcado')).toHaveLength(4)
})

test('sem rolos ativos: estado vazio com link para lançar', async () => {
  ui('p2', 'Neptune', false)
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar rolo no bico' }))
  expect(await screen.findByText('Nenhum rolo ativo no estoque.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Lançar rolos' })).toHaveAttribute('href', '/estoque/lancar')
})

test('um toque escolhe, salva, fecha e anuncia; trocar não gera evento de rolo', async () => {
  const [a] = await createSpools({ filamentId: PLA, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const events = await db.spoolEvents.count()
  ui('p1', 'Flash', true)
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar rolo no slot 2' }))
  const dialog = await screen.findByRole('dialog', { name: 'Rolo no slot 2 · Flash' })
  expect(within(dialog).queryByRole('searchbox')).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: 'Remover rolo deste slot' })).not.toBeInTheDocument()
  await userEvent.click(within(dialog).getByRole('button', { name: /^R-001, PLA Preto \(Genérico\), 1.000 g restantes/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(await screen.findByRole('link', { name: a.code })).toHaveAttribute('href', `/rolo/${a.id}`)
  expect(screen.getByRole('status')).toHaveTextContent('R-001 marcado no slot 2')
  expect(screen.getByRole('button', { name: 'Trocar rolo do slot 2' })).toHaveFocus()
  expect(await db.spoolEvents.count()).toBe(events)
  expect((await db.printerLoads.get('load:p1:1'))?.spoolId).toBe(a.id)
})

test('rolo de outra impressora aparece em "Já carregados" e a troca anuncia de onde saiu', async () => {
  const [a] = await createSpools({ filamentId: PLA, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await marcar('p2', 0, a.id)
  ui('p1', 'Flash', true)
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar rolo no slot 1' }))
  const dialog = await screen.findByRole('dialog')
  const group = within(dialog).getByRole('region', { name: 'Já carregados' })
  expect(within(group).getByText('Neptune · Bico')).toBeInTheDocument()
  await userEvent.click(within(group).getByRole('button'))
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('R-001 marcado no slot 1; saiu da Neptune'))
  expect(await db.printerLoads.get('load:p2:0')).toMatchObject({ deleted: true })
})

test('atual com aria-current, Remover rolo deste slot, acabando e vazio', async () => {
  const [a, b] = await createSpools({ filamentId: PLA, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200, quantity: 2 })
  await adjustSpool(a.id, 90)
  await marcar('p2', 0, a.id)
  ui('p2', 'Neptune', false)
  expect(await screen.findByText('acabando')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Trocar rolo do bico' }))
  const dialog = await screen.findByRole('dialog', { name: 'Rolo no bico · Neptune' })
  const current = within(dialog).getByRole('button', { name: /^R-001, .*90 g restantes, acabando, atual/ })
  expect(current).toHaveAttribute('aria-current', 'true')
  expect(within(dialog).getByRole('button', { name: /^R-002, / })).not.toHaveAttribute('aria-current')
  void b
  await userEvent.click(within(dialog).getByRole('button', { name: 'Remover rolo deste slot' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(await screen.findByText('Nenhum rolo marcado')).toBeInTheDocument()
})

test('rolo apagado do estoque: aviso e botão Trocar', async () => {
  await marcar('p2', 0, 'sumiu')
  ui('p2', 'Neptune', false)
  expect(await screen.findByText('Rolo não está mais no estoque')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Trocar rolo do bico' })).toBeInTheDocument()
})

test('busca só com mais de 8 rolos ativos', async () => {
  await createSpools({ filamentId: PLA, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200, quantity: 9 })
  ui('p2', 'Neptune', false)
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar rolo no bico' }))
  const dialog = await screen.findByRole('dialog')
  await userEvent.type(within(dialog).getByRole('searchbox'), 'zzz')
  expect(within(dialog).getByText('Nenhum rolo encontrado.')).toBeInTheDocument()
})
