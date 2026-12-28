import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { StockScreen } from './StockScreen'
import { consumeSpool, createSpools, setSpoolStatus } from './stockService'
import { seedTestData } from '../test/fixtures'

async function renderScreen(path = '/estoque') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/estoque" element={<StockScreen />} />
        <Route path="/rolo/:id" element={<p>Rolo aberto</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

let filaments: Awaited<ReturnType<typeof repo.filaments.list>>
let locations: Awaited<ReturnType<typeof repo.locations.list>>

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  filaments = await repo.filaments.list()
  locations = (await repo.locations.list()).sort((a, b) => a.order - b.order)
})

test('sem rolos mostra o aviso e o resumo zerado', async () => {
  await renderScreen()
  expect(await screen.findByText('Nenhum rolo cadastrado. Escreva o que comprou ou cole sua planilha para lançar tudo de uma vez, ou use Novo rolo.')).toBeInTheDocument()
  expect(screen.getByText(/0 rolos · 0,0 kg/)).toBeInTheDocument()
})

test('estoque vazio oferece Lançar por texto (principal) e Lançar lista', async () => {
  await renderScreen()
  const empty = (await screen.findByText(/Escreva o que comprou ou cole sua planilha/)).parentElement as HTMLElement
  expect(within(empty).getByRole('link', { name: 'Lançar por texto' })).toHaveAttribute('href', '/estoque/lancar?modo=texto')
  expect(within(empty).getByRole('link', { name: 'Lançar lista' })).toHaveAttribute('href', '/estoque/lancar')
  expect(within(empty).getByRole('link', { name: 'Lançar por texto' }).className).toContain('bg-orange-300')
  expect(within(empty).getByRole('link', { name: 'Lançar lista' }).className).not.toContain('bg-orange-300')
})

test('com rolos, Lançar lista aparece ao lado de Novo rolo', async () => {
  await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await renderScreen()
  await screen.findByRole('region', { name: 'Casa A' })
  expect(screen.getByRole('link', { name: 'Lançar lista' })).toHaveAttribute('href', '/estoque/lancar')
  expect(screen.getByRole('link', { name: 'Lançar por texto' })).toHaveAttribute('href', '/estoque/lancar?modo=texto')
  expect(screen.getByRole('button', { name: 'Novo rolo' })).toBeInTheDocument()
  // ordem do DOM = ordem visual: Lançar por texto, Lançar lista, Novo rolo
  const order = [screen.getByRole('link', { name: 'Lançar por texto' }), screen.getByRole('link', { name: 'Lançar lista' }), screen.getByRole('button', { name: 'Novo rolo' })]
  for (let i = 0; i < 2; i++) expect(order[i].compareDocumentPosition(order[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('agrupa por local com resumo e restante formatado', async () => {
  const [a] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1240, tareG: 200 })
  await createSpools({ filamentId: filaments[0].id, locationId: locations[1].id, initialNetG: 1000, tareG: 200, quantity: 2 })
  await consumeSpool(a.id, 100)
  await renderScreen()
  const casaA = await screen.findByRole('region', { name: 'Casa A' })
  expect(within(casaA).getByRole('heading')).toHaveTextContent('Casa A · 1 rolo · 1,1 kg')
  expect(within(casaA).getByText(/1\.140 g/)).toBeInTheDocument()
  expect(within(casaA).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '92')
  expect(within(screen.getByRole('region', { name: 'Casa B' })).getByRole('heading')).toHaveTextContent('Casa B · 2 rolos · 2,0 kg')
  expect(screen.getByText(/3 rolos · 3,1 kg/)).toBeInTheDocument()
})

test('filtra por local, busca e status', async () => {
  const [a, b] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200, quantity: 2 })
  const other = await repo.filaments.save({ ...filaments[0], id: 'f-other', colorName: 'Vermelho' })
  await createSpools({ filamentId: other.id, locationId: locations[1].id, initialNetG: 1000, tareG: 200 })
  await setSpoolStatus(b.id, 'empty')
  await renderScreen()
  await screen.findByRole('region', { name: 'Casa B' })
  expect(screen.queryByText('R-002')).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('Local'), locations[0].id)
  expect(screen.queryByRole('region', { name: 'Casa B' })).toBeNull()
  expect(screen.getByText(a.code)).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Status'), 'empty')
  expect(await screen.findByText('R-002')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Busca'), 'r-001')
  expect(screen.getByText(/Nenhum rolo encontrado/)).toBeInTheDocument()
})

test('avisa estoque baixo e código repetido', async () => {
  const [a] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await consumeSpool(a.id, 900)
  await repo.spools.save({ ...a, id: 'dup', createdAt: '2026-10-15T00:00:00.000Z' })
  await renderScreen()
  expect((await screen.findAllByText('estoque baixo')).length).toBeGreaterThan(0)
  expect(screen.getAllByText('código repetido')).toHaveLength(2)
})

test('Novo rolo abre o formulário e cadastra', async () => {
  await renderScreen()
  await userEvent.click(await screen.findByRole('button', { name: 'Novo rolo' }))
  // Salvar só habilita depois que filamentos e locais chegam pela live query.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled())
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(await screen.findByText('R-001')).toBeInTheDocument()
  // A lista atualiza pela live query antes de o formulário fechar (ele fecha depois que a gravação termina).
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Novo rolo' })).toBeNull())
})

test('a aba Catálogo mostra os filamentos sem duplicar o título', async () => {
  await renderScreen('/estoque?aba=catalogo')
  expect(await screen.findByRole('button', { name: 'Novo filamento' })).toBeInTheDocument()
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Catálogo' })).toHaveAttribute('aria-pressed', 'true')
  await userEvent.click(screen.getByRole('button', { name: 'Rolos' }))
  expect(await screen.findByRole('button', { name: 'Novo rolo' })).toBeInTheDocument()
})

test('Total por filamento lista o total dos rolos ativos', async () => {
  await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200, quantity: 2 })
  await renderScreen()
  const summary = await screen.findByText('Total por filamento')
  expect(within(summary.closest('details') as HTMLElement).getByText('2.000 g')).toBeInTheDocument()
})

test('cada rolo ativo tem as ações Pesar, Consumir e Mover', async () => {
  await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await renderScreen()
  for (const name of ['Pesar', 'Consumir', 'Mover']) expect(await screen.findByRole('button', { name })).toBeInTheDocument()
})

test('Total por filamento mostra filamento só com rolo vazio, 0 g e estoque baixo', async () => {
  const [a] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await setSpoolStatus(a.id, 'empty')
  await renderScreen()
  const summary = await screen.findByText('Total por filamento')
  const details = summary.closest('details') as HTMLElement
  expect(within(details).getByText('0 g')).toBeInTheDocument()
  expect(within(details).getByText('estoque baixo')).toBeInTheDocument()
})

test('filtro Arquivados mostra rolos de locais arquivados', async () => {
  const [a] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await createSpools({ filamentId: filaments[0].id, locationId: locations[1].id, initialNetG: 1000, tareG: 200 })
  await renderScreen()
  await screen.findByText(a.code)
  expect(within(screen.getByLabelText('Local')).queryByRole('option', { name: 'Arquivados' })).toBeNull()
  await repo.locations.update(locations[0].id, (l) => ({ ...l, archived: true }))
  // A opção só aparece depois que a live query reflete o arquivamento.
  await within(screen.getByLabelText('Local')).findByRole('option', { name: 'Arquivados' })
  await userEvent.selectOptions(screen.getByLabelText('Local'), 'Arquivados')
  expect(await screen.findByRole('region', { name: locations[0].name })).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: locations[1].name })).toBeNull()
})

test('rolos de um local vêm ordenados pelo código', async () => {
  const [a] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200, quantity: 3 })
  await repo.spools.save({ ...a, code: 'R-010' })
  await renderScreen()
  const casaA = await screen.findByRole('region', { name: 'Casa A' })
  const codes = within(casaA).getAllByText(/^R-\d+$/).map((el) => el.textContent)
  expect(codes).toEqual(['R-002', 'R-003', 'R-010'])
})

test('busca acha com as palavras em qualquer ordem, sem acento nem caixa', async () => {
  const f = await repo.filaments.save({ ...filaments[0], id: 'f-3d', brand: '3D Fila', type: 'PETG', colorName: 'Azul Céu' })
  const [a] = await createSpools({ filamentId: f.id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await renderScreen()
  await screen.findByText(a.code)
  const busca = screen.getByLabelText('Busca')
  for (const q of ['3d fila petg', 'PETG 3D', 'ceu azul fila', 'petg']) {
    await userEvent.clear(busca)
    await userEvent.type(busca, q)
    const casaA = screen.getByRole('region', { name: 'Casa A' })
    expect(within(casaA).getByText(a.code)).toBeInTheDocument()
    expect(within(casaA).getAllByText(/^R-\d+$/)).toHaveLength(1)
  }
  await userEvent.clear(busca)
  await userEvent.type(busca, '3d fila pla')
  expect(screen.getByText(/Nenhum rolo encontrado/)).toBeInTheDocument()
})

test('"Acabando (N)" filtra só os rolos com estoque baixo e volta ao tocar de novo', async () => {
  const [low] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  const [full] = await createSpools({ filamentId: filaments[0].id, locationId: locations[1].id, initialNetG: 1000, tareG: 200 })
  await consumeSpool(low.id, 900)
  await renderScreen()
  const btn = await screen.findByRole('button', { name: 'Acabando (1)' })
  expect(btn).toHaveAttribute('aria-pressed', 'false')
  await userEvent.click(btn)
  expect(btn).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText(low.code)).toBeInTheDocument()
  expect(screen.queryByText(full.code)).toBeNull()
  expect(screen.queryByRole('region', { name: 'Casa B' })).toBeNull()
  await userEvent.click(btn)
  expect(screen.getByText(full.code)).toBeInTheDocument()
})

test('sem rolo acabando, o filtro "Acabando" não aparece', async () => {
  const [a] = await createSpools({ filamentId: filaments[0].id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await renderScreen()
  await screen.findByText(a.code)
  expect(screen.queryByRole('button', { name: /^Acabando/ })).toBeNull()
})

test('Total por filamento vem em ordem alfabética', async () => {
  const z = await repo.filaments.save({ ...filaments[0], id: 'f-z', type: 'TPU', colorName: 'Azul', brand: 'Zeta' })
  const a = await repo.filaments.save({ ...filaments[0], id: 'f-a', type: 'ABS', colorName: 'Preto', brand: 'Alfa' })
  for (const f of [z, a]) await createSpools({ filamentId: f.id, locationId: locations[0].id, initialNetG: 1000, tareG: 200 })
  await renderScreen()
  const details = (await screen.findByText('Total por filamento')).closest('details') as HTMLElement
  const names = within(details).getAllByRole('listitem').map((li) => li.textContent ?? '')
  expect(names[0]).toMatch(/^ABS Preto \(Alfa\)/)
  expect(names[names.length - 1]).toMatch(/^TPU Azul \(Zeta\)/)
})
