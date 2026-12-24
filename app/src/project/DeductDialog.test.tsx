import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import * as stockService from '../stock/stockService'
import { db } from '../db/db'
import { setDeviceLocation } from '../db/deviceLocation'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Part } from '../domain/types'
import { spoolRemaining } from '../stock/stock'
import { createSpools } from '../stock/stockService'
import { DeductDialog } from './DeductDialog'
import { newProject } from './record'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

vi.mock('../stock/stockService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../stock/stockService')>()
  return { ...actual, deductForPart: vi.fn(actual.deductForPart) }
})

const fil = SEED_FILAMENTS[0].id
const part: Part = {
  id: 'p1', name: 'Vaso', printerId: '', printHours: 1, quantity: 2, reprints: 1,
  materials: [{ filamentId: fil, grams: 10 }], status: 'printed', fileIds: [],
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  await seedProject('printed')
})

async function seedProject(status: Part['status']) {
  const p = newProject({ printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS })
  await repo.projects.save({ ...p, id: 'pr1', parts: [{ ...part, status }] })
}

const remaining = async (spoolId: string) => spoolRemaining((await repo.spoolEvents.list()).filter((e) => e.spoolId === spoolId))

test('sugere o rolo do local do aparelho e desconta gramas x (quantidade + reimpressões)', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const [b] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 500, tareG: 200 })
  await setDeviceLocation('seed-location-casa-b')
  const onClose = vi.fn()
  render(<DeductDialog projectId="pr1" part={part} onClose={onClose} />)
  expect(await screen.findByText(/30 g/)).toBeInTheDocument()
  const select = screen.getByRole('combobox')
  await waitFor(() => expect(select).toHaveValue(b.id))
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(await remaining(b.id)).toBe(470)
  expect(await remaining(a.id)).toBe(1000)
  const ev = (await repo.spoolEvents.list()).find((e) => e.kind === 'consume')!
  expect([ev.projectId, ev.partId]).toEqual(['pr1', 'p1'])
})

test('Não descontar e Pular não gravam consumo', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const onClose = vi.fn()
  render(<DeductDialog projectId="pr1" part={part} onClose={onClose} />)
  await userEvent.selectOptions(await screen.findByRole('combobox'), 'Não descontar')
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  await userEvent.click(screen.getByRole('button', { name: 'Pular' }))
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(0)
})

test('desabilita os botões enquanto grava e não grava duas vezes', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const actual = await vi.importActual<typeof import('../stock/stockService')>('../stock/stockService')
  let release!: () => void
  const gate = new Promise<void>((r) => { release = r })
  vi.mocked(stockService.deductForPart).mockImplementationOnce(async (...args) => {
    await gate
    return actual.deductForPart(...args)
  })
  const onClose = vi.fn()
  render(<DeductDialog projectId="pr1" part={part} onClose={onClose} />)
  const button = await screen.findByRole('button', { name: 'Descontar' })
  await waitFor(() => expect(screen.getByRole('combobox')).not.toHaveValue(''))
  await userEvent.click(button)
  expect(button).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Pular' })).toBeDisabled()
  await userEvent.click(button)
  release()
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  expect(vi.mocked(stockService.deductForPart)).toHaveBeenCalledTimes(1)
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(1)
})

test('não desconta se a peça deixou de estar impressa enquanto o diálogo estava aberto', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const onClose = vi.fn()
  render(<DeductDialog projectId="pr1" part={part} onClose={onClose} />)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue(a.id))
  await repo.projects.update('pr1', (p) => ({ ...p, parts: p.parts.map((x) => ({ ...x, status: 'todo' as const })) }))
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  await waitFor(() => expect(onClose).toHaveBeenCalled())
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(0)
})

test('ignora o local do aparelho quando ele está arquivado', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 500, tareG: 200 })
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await setDeviceLocation('seed-location-casa-b')
  await repo.locations.update('seed-location-casa-b', (l) => ({ ...l, archived: true }))
  render(<DeductDialog projectId="pr1" part={part} onClose={vi.fn()} />)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue(a.id))
})
