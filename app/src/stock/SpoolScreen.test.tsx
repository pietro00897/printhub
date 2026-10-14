import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { ensureSeeds } from '../db/seeds'
import { SpoolScreen } from './SpoolScreen'
import { consumeSpool, createSpools, moveSpool, weighSpool } from './stockService'

let spoolId: string
const T = (n: number) => new Date(Date.UTC(2026, 0, 1, 12, n))

function renderAt(id: string) {
  render(
    <MemoryRouter initialEntries={[`/rolo/${id}`]}>
      <Routes>
        <Route path="/rolo/:id" element={<SpoolScreen />} />
        <Route path="/estoque" element={<p>Tela de estoque</p>} />
        <Route path="/projeto/:id" element={<p>Projeto</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeds(db)
  const filament = (await repo.filaments.list())[0]
  const [s] = await createSpools({ filamentId: filament.id, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 }, T(0))
  spoolId = s.id
})

test('rolo inexistente mostra o aviso', async () => {
  renderAt('nada')
  expect(await screen.findByText('Rolo não encontrado.')).toBeInTheDocument()
})

test('mostra cabeçalho e histórico do mais novo para o mais antigo', async () => {
  await consumeSpool(spoolId, 35, { note: 'teste', projectId: 'p1', partId: 'x', now: T(1) })
  await moveSpool(spoolId, 'seed-location-transito', T(2))
  await weighSpool(spoolId, 900, {}, undefined)
  renderAt(spoolId)
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('R-001')
  const items = within(screen.getByRole('region', { name: 'Histórico' })).getAllByRole('listitem')
  expect(items).toHaveLength(4)
  expect(items[0]).toHaveTextContent('Pesagem')
  expect(items[0]).toHaveTextContent('= 700 g')
  expect(items[1]).toHaveTextContent('Casa A → Em trânsito')
  expect(items[2]).toHaveTextContent('−35 g')
  expect(items[2]).toHaveTextContent('teste')
  expect(within(items[2]).getByRole('link', { name: 'projeto' })).toHaveAttribute('href', '/projeto/p1')
  expect(items[3]).toHaveTextContent('Cadastro')
})

test('edita código e notas', async () => {
  renderAt(spoolId)
  const code = await screen.findByLabelText('Código')
  await userEvent.clear(code)
  await userEvent.type(code, 'R-042')
  await userEvent.type(screen.getByLabelText('Notas'), 'prateleira 2')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => expect((await repo.spools.get(spoolId))?.code).toBe('R-042'))
  expect((await repo.spools.get(spoolId))?.notes).toBe('prateleira 2')
})

test('marcar vazio e reativar', async () => {
  renderAt(spoolId)
  await userEvent.click(await screen.findByRole('button', { name: 'Marcar vazio' }))
  await vi.waitFor(async () => expect((await repo.spools.get(spoolId))?.status).toBe('empty'))
  await userEvent.click(await screen.findByRole('button', { name: 'Reativar' }))
  await vi.waitFor(async () => expect((await repo.spools.get(spoolId))?.status).toBe('active'))
})

test('arquivar muda o status', async () => {
  renderAt(spoolId)
  await userEvent.click(await screen.findByRole('button', { name: 'Arquivar' }))
  await vi.waitFor(async () => expect((await repo.spools.get(spoolId))?.status).toBe('archived'))
})

test('excluir pede confirmação, apaga e volta ao estoque', async () => {
  renderAt(spoolId)
  await userEvent.click(await screen.findByRole('button', { name: 'Excluir' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(await repo.spools.get(spoolId)).toBeDefined()
  await userEvent.click(screen.getByRole('button', { name: 'Excluir' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }))
  expect(await screen.findByText('Tela de estoque')).toBeInTheDocument()
  expect(await repo.spools.get(spoolId)).toBeUndefined()
})

test('salvar o form só com notas editadas não desfaz a tara mudada por uma pesagem', async () => {
  renderAt(spoolId)
  const notes = await screen.findByLabelText('Notas')
  await weighSpool(spoolId, 900, { tareG: 250, now: T(5) })
  await vi.waitFor(() => expect(screen.getByLabelText('Tara (g)')).toHaveValue('250'))
  await userEvent.type(notes, 'prateleira')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => expect((await repo.spools.get(spoolId))?.notes).toBe('prateleira'))
  expect((await repo.spools.get(spoolId))?.tareG).toBe(250)
})

test('mudar o peso inicial sem pesagem acompanha o evento de cadastro', async () => {
  await consumeSpool(spoolId, 100, { now: T(1) })
  renderAt(spoolId)
  const net = await screen.findByLabelText('Peso líquido inicial (g)')
  await userEvent.clear(net)
  await userEvent.type(net, '800')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => expect((await repo.spools.get(spoolId))?.initialNetG).toBe(800))
  const create = (await repo.spoolEvents.list()).find((e) => e.kind === 'create')
  expect(create?.netG).toBe(800)
})

test('mudar o peso inicial depois de uma pesagem só muda o campo', async () => {
  await weighSpool(spoolId, 900, { now: T(1) })
  renderAt(spoolId)
  const net = await screen.findByLabelText('Peso líquido inicial (g)')
  await userEvent.clear(net)
  await userEvent.type(net, '800')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await vi.waitFor(async () => expect((await repo.spools.get(spoolId))?.initialNetG).toBe(800))
  expect((await repo.spoolEvents.list()).find((e) => e.kind === 'create')?.netG).toBe(1000)
})

test('excluir também apaga os eventos do rolo', async () => {
  await consumeSpool(spoolId, 10, { now: T(1) })
  renderAt(spoolId)
  await userEvent.click(await screen.findByRole('button', { name: 'Excluir' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar exclusão' }))
  await screen.findByText('Tela de estoque')
  expect(await repo.spoolEvents.list()).toHaveLength(0)
  expect((await db.spoolEvents.toArray()).every((e) => e.deleted)).toBe(true)
})
