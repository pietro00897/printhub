import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { ensureSeeds, SEED_FILAMENTS } from '../db/seeds'
import { createSpools, setSpoolStatus } from '../stock/stockService'
import { MaterialsEditor } from './MaterialsEditor'

const fil = SEED_FILAMENTS[0].id
const noop = () => {}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeds(db)
})

test('sem rolos não mostra nada de estoque', async () => {
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 50 }]} filaments={SEED_FILAMENTS} onChange={noop} />)
  await screen.findByLabelText('Gramas 1')
  await new Promise((r) => setTimeout(r, 30))
  expect(screen.queryByText(/em estoque/)).toBeNull()
})

test('mostra o estoque do filamento sem aviso quando basta', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 640, tareG: 200 })
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 100 }]} filaments={SEED_FILAMENTS} quantity={2} onChange={noop} />)
  expect(await screen.findByText(/em estoque: 640 g/)).toBeInTheDocument()
  expect(screen.queryByText('estoque insuficiente')).toBeNull()
})

test('avisa quando gramas x quantidade passam do estoque', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 640, tareG: 200 })
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 400 }]} filaments={SEED_FILAMENTS} quantity={2} onChange={noop} />)
  expect(await screen.findByText('estoque insuficiente')).toBeInTheDocument()
})

test('filamento com rolos, mas nenhum ativo, mostra 0 g e estoque insuficiente', async () => {
  const [s] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 640, tareG: 200 })
  await setSpoolStatus(s.id, 'empty')
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 10 }]} filaments={SEED_FILAMENTS} onChange={noop} />)
  expect(await screen.findByText(/em estoque: 0 g/)).toBeInTheDocument()
  expect(screen.getByText('estoque insuficiente')).toBeInTheDocument()
})
