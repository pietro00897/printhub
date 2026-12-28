import { render, screen } from '@testing-library/react'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { SEED_FILAMENTS } from '../db/seeds'
import { createSpools, setSpoolStatus } from '../stock/stockService'
import { MaterialsEditor } from './MaterialsEditor'
import { seedTestData } from '../test/fixtures'

const fil = SEED_FILAMENTS[0].id
const noop = () => {}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('sem rolos não mostra nada de estoque', async () => {
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 50 }]} filaments={SEED_FILAMENTS} onChange={noop} />)
  await screen.findByLabelText('Gramas 1')
  await new Promise((r) => setTimeout(r, 30))
  expect(screen.getByText('Sem rolo no estoque')).toBeInTheDocument()
})

test('mostra o estoque do filamento sem aviso quando basta', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 640, tareG: 200 })
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 100 }]} filaments={SEED_FILAMENTS} quantity={2} onChange={noop} />)
  expect(await screen.findByText(/640 g no estoque/)).toBeInTheDocument()
  expect(screen.queryByText(/não dá para esta peça/)).toBeNull()
})

test('avisa quando gramas x quantidade passam do estoque', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 640, tareG: 200 })
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 400 }]} filaments={SEED_FILAMENTS} quantity={2} onChange={noop} />)
  expect(await screen.findByText(/não dá para esta peça/)).toBeInTheDocument()
})

test('filamento com rolos, mas nenhum ativo, mostra 0 g e que não dá para a peça', async () => {
  const [s] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 640, tareG: 200 })
  await setSpoolStatus(s.id, 'empty')
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 10 }]} filaments={SEED_FILAMENTS} onChange={noop} />)
  expect(await screen.findByText(/0 g no estoque/)).toBeInTheDocument()
  expect(screen.getByText(/não dá para esta peça/)).toBeInTheDocument()
})

test('abaixo de 768 px o filamento ocupa a linha inteira e Gramas + X vão embaixo', () => {
  render(
    <MaterialsEditor
      materials={[{ filamentId: fil, grams: 50 }, { filamentId: fil, grams: 20 }]}
      filaments={SEED_FILAMENTS}
      onChange={noop}
    />,
  )
  const select = screen.getByLabelText('Filamento 1')
  expect(select.closest('div.grid')).toHaveClass('max-md:grid-cols-[minmax(0,1fr)_2.75rem]')
  expect(select.closest('[class~="max-md:col-span-2"]')).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Remover filamento 1' })).toHaveClass('max-md:size-11')
})

test('gramas com fração aparecem com vírgula (43,31), não com ponto', async () => {
  render(<MaterialsEditor materials={[{ filamentId: fil, grams: 43.31 }]} filaments={SEED_FILAMENTS} onChange={noop} />)
  expect(await screen.findByLabelText('Gramas 1')).toHaveValue('43,31')
})
