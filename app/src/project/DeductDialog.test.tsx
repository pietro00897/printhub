import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { setDeviceLocation } from '../db/deviceLocation'
import { repo } from '../db/repo'
import { ensureSeeds, SEED_FILAMENTS } from '../db/seeds'
import type { Part } from '../domain/types'
import { spoolRemaining } from '../stock/stock'
import { createSpools } from '../stock/stockService'
import { DeductDialog } from './DeductDialog'

const fil = SEED_FILAMENTS[0].id
const part: Part = {
  id: 'p1', name: 'Vaso', printerId: '', printHours: 1, quantity: 2, reprints: 1,
  materials: [{ filamentId: fil, grams: 10 }], status: 'printed', fileIds: [],
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeds(db)
})

const remaining = async (spoolId: string) => spoolRemaining((await repo.spoolEvents.list()).filter((e) => e.spoolId === spoolId))

test('sugere o rolo do local do aparelho e desconta gramas x (quantidade + reimpressões)', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const [b] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 500, tareG: 200 })
  await setDeviceLocation('seed-location-casa-b')
  const onClose = vi.fn()
  render(<DeductDialog projectId="pr1" part={part} onClose={onClose} />)
  expect(await screen.findByText(/30 g/)).toBeInTheDocument()
  const select = screen.getByRole('combobox')
  await vi.waitFor(() => expect(select).toHaveValue(b.id))
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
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
  await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
  await userEvent.click(screen.getByRole('button', { name: 'Pular' }))
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(0)
})
