import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_FILAMENTS } from '../db/seeds'
import { SpoolForm } from './SpoolForm'
import { seedTestData } from '../test/fixtures'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

async function setup(onDone = vi.fn()) {
  const filaments = await repo.filaments.list()
  const locations = (await repo.locations.list()).sort((a, b) => a.order - b.order)
  render(<SpoolForm filaments={filaments} locations={locations} spools={await repo.spools.list()} onDone={onDone} />)
  return { filaments, locations, onDone }
}

test('usa o peso do filamento como padrão e a tara de 200 g', async () => {
  await setup()
  expect(screen.getByLabelText('Peso líquido inicial (g)')).toHaveValue(String(SEED_FILAMENTS[0].spoolWeightG))
  expect(screen.getByLabelText('Tara (g)')).toHaveValue('200')
})

test('salvar cadastra N rolos com evento de cadastro', async () => {
  const { locations, onDone } = await setup()
  await userEvent.selectOptions(screen.getByLabelText('Local'), locations[1].id)
  await userEvent.clear(screen.getByLabelText('Quantidade'))
  await userEvent.type(screen.getByLabelText('Quantidade'), '3')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(onDone).toHaveBeenCalled())
  const spools = await repo.spools.list()
  expect(spools.map((s) => s.code).sort()).toEqual(['R-001', 'R-002', 'R-003'])
  expect(spools.every((s) => s.locationId === locations[1].id)).toBe(true)
  expect(await repo.spoolEvents.list()).toHaveLength(3)
})

test('quantidade fora de 1–50 desabilita Salvar', async () => {
  await setup()
  await userEvent.clear(screen.getByLabelText('Quantidade'))
  await userEvent.type(screen.getByLabelText('Quantidade'), '51')
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
})

test('a tara segue a do último rolo do mesmo filamento', async () => {
  const filaments = await repo.filaments.list()
  const locations = await repo.locations.list()
  const { createSpools } = await import('./stockService')
  await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 245 })
  render(<SpoolForm filaments={filaments} locations={locations} spools={await repo.spools.list()} onDone={() => {}} />)
  expect(screen.getByLabelText('Tara (g)')).toHaveValue('245')
})

test('local padrão arquivado ou inexistente cai no primeiro local selecionável', async () => {
  const filaments = await repo.filaments.list()
  const locations = (await repo.locations.list()).sort((a, b) => a.order - b.order)
  const archived = { ...locations[1], archived: true }
  render(<SpoolForm filaments={filaments} locations={[locations[0], archived]} spools={[]} defaultLocationId={archived.id} onDone={() => {}} />)
  expect(screen.getByLabelText('Local')).toHaveValue(locations[0].id)
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect((await repo.spools.list())[0]?.locationId).toBe(locations[0].id))
})

test('local padrão válido é usado', async () => {
  const filaments = await repo.filaments.list()
  const locations = (await repo.locations.list()).sort((a, b) => a.order - b.order)
  render(<SpoolForm filaments={filaments} locations={locations} spools={[]} defaultLocationId={locations[1].id} onDone={() => {}} />)
  expect(screen.getByLabelText('Local')).toHaveValue(locations[1].id)
})

test('a dica só aparece com quantidade inválida e não vira nome do botão', async () => {
  await setup()
  const save = screen.getByRole('button', { name: 'Salvar' })
  expect(save).toBeEnabled()
  expect(save).not.toHaveAttribute('title')
  expect(save).toHaveAccessibleDescription('')
  await userEvent.clear(screen.getByLabelText('Quantidade'))
  await userEvent.type(screen.getByLabelText('Quantidade'), '51')
  expect(save).toBeDisabled()
  expect(screen.getByText('Escolha o filamento, o local e uma quantidade de 1 a 50.')).toBeVisible()
  expect(save).toHaveAccessibleDescription('Escolha o filamento, o local e uma quantidade de 1 a 50.')
})

test('quantidade fracionada ("2,5") não passa e mostra a mensagem', async () => {
  await setup()
  const qty = screen.getByLabelText('Quantidade')
  await userEvent.clear(qty)
  await userEvent.type(qty, '2,5')
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  expect(qty).toHaveAttribute('aria-invalid', 'true')
  expect(qty).toHaveAccessibleDescription('Use um número inteiro de 1 a 50.')
  await userEvent.clear(qty)
  await userEvent.type(qty, '0')
  expect(screen.getByText('Use um número inteiro de 1 a 50.')).toBeInTheDocument()
  await userEvent.clear(qty)
  await userEvent.type(qty, '2')
  expect(screen.queryByText('Use um número inteiro de 1 a 50.')).toBeNull()
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled()
})
