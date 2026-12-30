import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { formatBRL } from '../domain/money'
import { seedTestData } from '../test/fixtures'
import { SpoolForm } from './SpoolForm'
import { SpoolScreen } from './SpoolScreen'
import { StockScreen } from './StockScreen'
import { consumeSpool, createSpools } from './stockService'

const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('topo do Estoque mostra o valor em estoque e o total de kg', async () => {
  const [f] = await repo.filaments.list()
  await repo.filaments.update(f.id, (x) => ({ ...x, pricePaidCents: 10000, spoolWeightG: 1000 }))
  const [a] = await createSpools({ filamentId: f.id, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200, pricePaidCents: 12000 })
  await createSpools({ filamentId: f.id, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await consumeSpool(a.id, 500)
  render(
    <MemoryRouter initialEntries={['/estoque']}>
      <Routes><Route path="/estoque" element={<StockScreen />} /></Routes>
    </MemoryRouter>,
  )
  expect((await screen.findAllByText(/2 rolos · 1,5 kg/)).length).toBeGreaterThan(0)
  // 500 g × R$ 0,12 + 1000 g × R$ 0,10
  expect(norm(screen.getByTestId('stock-value').textContent)).toBe(norm(`Valor em estoque: ${formatBRL(16000)}`))
})

test('novo rolo sugere o preço do filamento e guarda o preço digitado no rolo, sem mudar o catálogo', async () => {
  const filaments = await repo.filaments.list()
  const locations = (await repo.locations.list()).sort((a, b) => a.order - b.order)
  const f = filaments[0]
  const onDone = vi.fn()
  render(<SpoolForm filaments={filaments} locations={locations} spools={[]} onDone={onDone} />)
  const price = screen.getByLabelText('Preço pago por rolo (R$)')
  expect(price).toHaveValue(formatBRL(f.pricePaidCents).replace(/R\$\s?/, ''))
  await userEvent.clear(price)
  await userEvent.type(price, '135,90')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(onDone).toHaveBeenCalled())
  const [spool] = await repo.spools.list()
  expect(spool.pricePaidCents).toBe(13590)
  expect((await repo.filaments.get(f.id))!.pricePaidCents).toBe(f.pricePaidCents)
})

test('tela do rolo mostra o custo do rolo e permite editar o preço', async () => {
  const [f] = await repo.filaments.list()
  await repo.filaments.update(f.id, (x) => ({ ...x, pricePaidCents: 10000, spoolWeightG: 1000 }))
  const [s] = await createSpools({ filamentId: f.id, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  render(
    <MemoryRouter initialEntries={[`/rolo/${s.id}`]}>
      <Routes><Route path="/rolo/:id" element={<SpoolScreen />} /></Routes>
    </MemoryRouter>,
  )
  expect(norm((await screen.findByTestId('spool-cost')).textContent)).toBe(norm(`${formatBRL(10000)}/kg · vale ${formatBRL(10000)}`))
  expect(screen.getByText('Sem preço próprio: usa o preço do catálogo.')).toBeInTheDocument()
  const price = screen.getByLabelText('Preço pago por este rolo (R$)')
  await userEvent.clear(price)
  await userEvent.type(price, '80')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect((await repo.spools.get(s.id))!.pricePaidCents).toBe(8000))
  await waitFor(() => expect(norm(screen.getByTestId('spool-cost').textContent)).toBe(norm(`${formatBRL(8000)}/kg · vale ${formatBRL(8000)}`)))
})
