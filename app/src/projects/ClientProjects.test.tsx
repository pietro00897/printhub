import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Client } from '../domain/types'
import { newProject } from '../project/record'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'
import { ClientProjects } from './ClientProjects'
import { orderProjectId } from './clientWork'

const ctx = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const client: Client = {
  id: 'c1', name: 'Ana', stage: 'fazer', position: 0, notes: '', updatedAt: '', deleted: false,
  orders: [{ id: 'o1', title: 'Chaveiros', total: 20, delivered: 8, valueCents: 12000 }],
}

function Opened() {
  return <p>Abriu {useParams().id}</p>
}

function renderBlock(onLeave = vi.fn()) {
  render(
    <MemoryRouter initialEntries={['/clientes']}>
      <Routes>
        <Route path="/clientes" element={<ClientProjects clientId="c1" onLeave={onLeave} />} />
        <Route path="/projeto/:id" element={<Opened />} />
      </Routes>
    </MemoryRouter>,
  )
  return onLeave
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  await repo.clients.save(client)
})

test('lista os projetos do cliente com o progresso e o pedido antigo só leitura', async () => {
  const p = newProject(ctx)
  await repo.projects.save({ ...p, name: 'Vaso', customer: 'ana', parts: [{ ...p.parts[0], quantity: 4, printedCount: 1, status: 'printing' }] })
  await repo.projects.save({ ...newProject(ctx), name: 'De outro', customer: 'Bruno' })
  renderBlock()
  const projects = await screen.findByRole('list', { name: 'Projetos deste cliente' })
  expect(within(projects).getByText('Vaso')).toBeInTheDocument()
  expect(within(projects).getByText('1/4 impressas')).toBeInTheDocument()
  expect(screen.queryByText('De outro')).toBeNull()
  const orders = screen.getByRole('list', { name: 'Pedidos antigos' })
  expect(within(orders).getByText('8 de 20 entregues')).toBeInTheDocument()
  expect(within(orders).queryByRole('textbox')).toBeNull()
})

test('Transformar em projeto cria o projeto, guarda o pedido e abre o projeto', async () => {
  const onLeave = renderBlock()
  await userEvent.click(await screen.findByRole('button', { name: 'Transformar em projeto' }))
  expect(await screen.findByText(`Abriu ${orderProjectId('o1')}`)).toBeInTheDocument()
  expect(onLeave).toHaveBeenCalled()
  const saved = (await repo.clients.get('c1'))!
  expect(saved.orders[0]).toMatchObject({ title: 'Chaveiros', total: 20, delivered: 8, valueCents: 12000, projectId: orderProjectId('o1') })
  expect((await repo.projects.get(orderProjectId('o1')))!.parts[0]).toMatchObject({ quantity: 20, printedCount: 8 })
})

test('pedido já convertido mostra Abrir projeto', async () => {
  await repo.clients.update('c1', (c) => ({ ...c, orders: [{ ...c.orders[0], projectId: 'px' }] }))
  await repo.projects.save({ ...newProject(ctx), id: 'px', name: 'Chaveiros', customer: 'Ana' })
  renderBlock()
  expect(await screen.findByRole('link', { name: 'Abrir projeto' })).toHaveAttribute('href', '/projeto/px')
  expect(screen.queryByRole('button', { name: 'Transformar em projeto' })).toBeNull()
})

test('Novo projeto já vem com o cliente', async () => {
  renderBlock()
  await userEvent.click(await screen.findByRole('button', { name: 'Novo projeto' }))
  await screen.findByText(/Abriu /)
  await waitFor(async () => expect((await repo.projects.list()).map((p) => p.customer)).toEqual(['Ana']))
})
