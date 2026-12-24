import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import type { Location } from '../domain/types'
import { SpoolActions } from './SpoolActions'
import { buildSpoolViews, spoolRemaining } from './stock'
import { createSpools } from './stockService'
import { seedTestData } from '../test/fixtures'

let locations: Location[]
let spoolId: string

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  locations = (await repo.locations.list()).sort((a, b) => a.order - b.order)
  const filament = (await repo.filaments.list())[0]
  const [s] = await createSpools({ filamentId: filament.id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  spoolId = s.id
})

async function renderActions() {
  const spool = (await repo.spools.get(spoolId))!
  const events = (await repo.spoolEvents.list()).filter((e) => e.spoolId === spoolId)
  const view = buildSpoolViews([spool], events)[0]
  render(<MemoryRouter><SpoolActions view={view} locations={locations} /></MemoryRouter>)
}

const remaining = async () => spoolRemaining((await repo.spoolEvents.list()).filter((e) => e.spoolId === spoolId))

test('pesar mostra o líquido e a diferença e grava a pesagem com a tara nova', async () => {
  await renderActions()
  await userEvent.click(screen.getByRole('button', { name: 'Pesar' }))
  await userEvent.type(screen.getByLabelText('Peso na balança (g)'), '900')
  expect(screen.getByText(/Líquido: 700 g \(Δ −300 g do calculado\)/)).toBeInTheDocument()
  await userEvent.clear(screen.getByLabelText('Tara (g)'))
  await userEvent.type(screen.getByLabelText('Tara (g)'), '250')
  expect(screen.getByText(/Líquido: 650 g/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await waitFor(async () => expect(await remaining()).toBe(650))
  expect((await repo.spools.get(spoolId))?.tareG).toBe(250)
})

test('consumir valida gramas > 0 e grava o consumo', async () => {
  await renderActions()
  await userEvent.click(screen.getByRole('button', { name: 'Consumir' }))
  expect(screen.getByRole('button', { name: 'Confirmar' })).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Gramas'), '35')
  await userEvent.type(screen.getByLabelText('Nota'), 'teste')
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await waitFor(async () => expect(await remaining()).toBe(965))
})

test('mover lista Em trânsito primeiro, desabilita o local atual e grava a movimentação', async () => {
  await renderActions()
  await userEvent.click(screen.getByRole('button', { name: 'Mover' }))
  const group = screen.getByRole('group', { name: 'Mover para' })
  const names = Array.from(group.querySelectorAll('button')).map((b) => b.textContent)
  expect(names.slice(0, 3)).toEqual(['Em trânsito', 'Casa A', 'Casa B'])
  expect(screen.getByRole('button', { name: 'Casa A' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Em trânsito' }))
  await waitFor(async () => expect((await repo.spools.get(spoolId))?.locationId).toBe('seed-location-transito'))
  const moves = (await repo.spoolEvents.list()).filter((e) => e.kind === 'move')
  expect(moves).toHaveLength(1)
})

test('consumo que zera o rolo oferece marcar vazio', async () => {
  await renderActions()
  await userEvent.click(screen.getByRole('button', { name: 'Consumir' }))
  await userEvent.type(screen.getByLabelText('Gramas'), '1000')
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  expect(await screen.findByText('Rolo acabou?')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Marcar vazio' }))
  await waitFor(async () => expect((await repo.spools.get(spoolId))?.status).toBe('empty'))
  expect(screen.queryByText('Rolo acabou?')).toBeNull()
})

test('"Não" dispensa o aviso sem mudar o status', async () => {
  await renderActions()
  await userEvent.click(screen.getByRole('button', { name: 'Consumir' }))
  await userEvent.type(screen.getByLabelText('Gramas'), '1200')
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Não' }))
  expect(screen.queryByText('Rolo acabou?')).toBeNull()
  expect((await repo.spools.get(spoolId))?.status).toBe('active')
})

test('pesar abaixo da tara avisa e só grava 0 g com confirmação', async () => {
  await renderActions()
  await userEvent.click(screen.getByRole('button', { name: 'Pesar' }))
  await userEvent.type(screen.getByLabelText('Peso na balança (g)'), '150{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('O peso é menor que o carretel vazio (tara 200 g). Confira a balança ou a tara.')
  expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
  // o Enter não gravou
  expect(await remaining()).toBe(1000)
  // corrigindo a tara, o aviso some e volta o Confirmar
  await userEvent.clear(screen.getByLabelText('Tara (g)'))
  await userEvent.type(screen.getByLabelText('Tara (g)'), '100')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('button', { name: 'Confirmar' })).toBeEnabled()
  await userEvent.clear(screen.getByLabelText('Tara (g)'))
  await userEvent.type(screen.getByLabelText('Tara (g)'), '200')
  await userEvent.click(screen.getByRole('button', { name: 'Gravar 0 g mesmo assim' }))
  await waitFor(async () => expect(await remaining()).toBe(0))
})
