import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Part } from '../domain/types'
import { createSpools, deductForPart } from '../stock/stockService'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'
import { ProjectScreen } from './ProjectScreen'
import { newProject } from './record'

const fil = SEED_FILAMENTS[0].id
const ctx = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const basePart: Part = {
  id: 'p1', name: 'Vaso', printerId: TEST_PRINTERS[0].id, printHours: 1, quantity: 3, reprints: 0,
  materials: [{ filamentId: fil, grams: 10 }], status: 'todo', fileIds: [],
}

async function renderWith(part: Partial<Part> = {}) {
  await repo.projects.save({ ...newProject(ctx), id: 'pr1', name: 'Pedido', parts: [{ ...basePart, ...part }] })
  render(
    <MemoryRouter initialEntries={['/projeto/pr1']}>
      <Routes><Route path="/projeto/:id" element={<ProjectScreen />} /></Routes>
    </MemoryRouter>,
  )
}

const stored = async () => (await repo.projects.get('pr1'))!.parts[0]

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('+1 conta unidades e mostra 2/3 impressas na peça e no total', async () => {
  await renderWith()
  const plus = await screen.findByRole('button', { name: 'Mais uma impressa em Vaso' })
  expect(screen.getByTestId('units-total')).toHaveTextContent('0/3 impressas')
  await userEvent.click(plus)
  await waitFor(async () => expect((await stored()).printedCount).toBe(1))
  await userEvent.click(plus)
  await waitFor(() => expect(screen.getByTestId('units-total')).toHaveTextContent('2/3 impressas'))
  expect(await stored()).toMatchObject({ printedCount: 2, status: 'printing' })
  expect(screen.getByLabelText('Impressas de Vaso')).toHaveValue('2')
})

test('chegar ao total marca impressa e abre a baixa do estoque; depois mostra "Baixado do estoque"', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await renderWith({ status: 'printing', printedCount: 2 })
  await userEvent.click(await screen.findByRole('button', { name: 'Mais uma impressa em Vaso' }))
  await waitFor(async () => expect((await stored()).status).toBe('printed'))
  const dialog = await screen.findByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(within(dialog).getByRole('button', { name: 'Descontar' }))
  expect(await screen.findByText('Baixado do estoque · 30 g')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Descontar do estoque' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Mais uma impressa em Vaso' })).toBeDisabled()
})

test('o campo grava o número digitado', async () => {
  await renderWith()
  const field = await screen.findByLabelText('Impressas de Vaso')
  await userEvent.clear(field)
  await userEvent.type(field, '2{Enter}')
  await waitFor(async () => expect((await stored()).printedCount).toBe(2))
})

test('impressa sem baixa oferece "Descontar do estoque"; com baixa, só mostra a marca', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await renderWith({ status: 'printed' })
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar do estoque' }))
  expect(await screen.findByRole('form', { name: 'Descontar do estoque' })).toBeInTheDocument()
})

test('peça impressa que já tem baixa não pede outra', async () => {
  const [spool] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await repo.projects.save({ ...newProject(ctx), id: 'pr1', parts: [{ ...basePart, status: 'printed' }] })
  await deductForPart('pr1', 'p1', [{ filamentId: fil, grams: 30, spoolId: spool.id, index: 0 }])
  render(
    <MemoryRouter initialEntries={['/projeto/pr1']}>
      <Routes><Route path="/projeto/:id" element={<ProjectScreen />} /></Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByText('Baixado do estoque · 30 g')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Descontar do estoque' })).toBeNull()
  // voltar a "a imprimir" zera o contador e oferece estornar
  await userEvent.selectOptions(screen.getByLabelText('Status de Vaso'), 'A imprimir')
  expect(await screen.findByText(/Estornar o desconto do estoque/)).toBeInTheDocument()
  await waitFor(async () => expect((await stored()).printedCount).toBe(0))
})
