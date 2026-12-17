import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { addClients } from './clients'
import { ClientsScreen } from './ClientsScreen'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const rowNames = () => within(screen.getByRole('list', { name: 'Clientes por prioridade' })).getAllByRole('listitem').map((li) => li.querySelector('button[title]:not([title="Arrastar"])')?.textContent)

test('vazio mostra a chamada e colar lista adiciona um por linha em Orçamento', async () => {
  const user = userEvent.setup()
  render(<ClientsScreen />)
  expect(await screen.findByText(/Nenhum cliente ainda/)).toBeInTheDocument()
  await user.click(screen.getAllByRole('button', { name: 'Colar lista' })[0])
  await user.type(screen.getByLabelText('Um cliente por linha'), 'Ana Teste{Enter}Bruno Teste{Enter}{Enter}ana teste')
  expect(screen.getByText(/2 serão adicionados · 1 repetido ignorado/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Adicionar 2' }))
  await waitFor(() => expect(rowNames()).toEqual(['Ana Teste', 'Bruno Teste']))
  expect(screen.getByLabelText('Etapa de Ana Teste')).toHaveValue('orcamento')
})

test('adiciona um cliente pelo campo', async () => {
  const user = userEvent.setup()
  render(<ClientsScreen />)
  await user.type(await screen.findByLabelText('Nome do novo cliente'), 'Carla Teste{Enter}')
  await waitFor(() => expect(rowNames()).toEqual(['Carla Teste']))
  expect(screen.getByLabelText('Nome do novo cliente')).toHaveValue('')
})

test('Pago some da lista, vai para Pagos, pode desfazer e voltar ao topo', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste', 'Bruno Teste'], db)
  render(<ClientsScreen />)
  await screen.findByText('Ana Teste')
  await user.selectOptions(screen.getByLabelText('Etapa de Bruno Teste'), 'pago')
  await waitFor(() => expect(rowNames()).toEqual(['Ana Teste']))
  expect(screen.getByText('Pagos (1)')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Desfazer' }))
  await waitFor(() => expect(rowNames()).toEqual(['Ana Teste', 'Bruno Teste']))
  await user.selectOptions(screen.getByLabelText('Etapa de Bruno Teste'), 'pago')
  await waitFor(() => expect(rowNames()).toEqual(['Ana Teste']))
  await user.click(screen.getByText('Pagos (1)'))
  await user.selectOptions(screen.getAllByLabelText('Etapa de Bruno Teste')[0], 'fazer')
  await waitFor(() => expect(rowNames()).toEqual(['Bruno Teste', 'Ana Teste']))
})

test('conta quem falta cobrar (Entregue)', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste', 'Bruno Teste'], db)
  render(<ClientsScreen />)
  await screen.findByText('Ana Teste')
  expect(screen.getByText('2 na lista')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Etapa de Ana Teste'), 'entregue')
  expect(await screen.findByText('2 na lista · 1 a cobrar')).toBeInTheDocument()
})

test('botões Subir/Descer e teclado na alça mudam a ordem e persistem', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste', 'Bruno Teste', 'Carla Teste'], db)
  render(<ClientsScreen />)
  await screen.findByText('Ana Teste')
  expect(screen.getByRole('button', { name: 'Subir Ana Teste' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Subir Carla Teste' }))
  await waitFor(() => expect(rowNames()).toEqual(['Ana Teste', 'Carla Teste', 'Bruno Teste']))
  screen.getByRole('button', { name: /Arrastar Ana Teste/ }).focus()
  await user.keyboard('{ArrowDown}')
  await waitFor(() => expect(rowNames()).toEqual(['Carla Teste', 'Ana Teste', 'Bruno Teste']))
  const saved = (await repo.clients.list()).sort((a, b) => a.position - b.position).map((c) => c.name)
  expect(saved).toEqual(['Carla Teste', 'Ana Teste', 'Bruno Teste'])
})

test('o pop-up guarda pedido, entregues de total e observações', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste'], db)
  render(<ClientsScreen />)
  await user.click(await screen.findByRole('button', { name: 'Ana Teste' }))
  const dialog = screen.getByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: '+ Adicionar pedido' }))
  await user.type(within(dialog).getByLabelText('Pedido'), 'Chaveiros')
  const total = within(dialog).getByLabelText('Total')
  await user.clear(total)
  await user.type(total, '100')
  const delivered = within(dialog).getByLabelText('Entregues')
  await user.clear(delivered)
  await user.type(delivered, '45')
  expect(within(dialog).getByText('45 de 100')).toBeInTheDocument()
  await user.type(within(dialog).getByLabelText('Observações'), 'prefere preto')
  await user.click(within(dialog).getByRole('button', { name: 'Fechar' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const [c] = await repo.clients.list()
  expect(c.orders).toMatchObject([{ title: 'Chaveiros', total: 100, delivered: 45 }])
  expect(c.notes).toBe('prefere preto')
  expect(screen.getByText('45 de 100')).toBeInTheDocument()
})

test('excluir cliente pede confirmação', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste'], db)
  render(<ClientsScreen />)
  await user.click(await screen.findByRole('button', { name: 'Ana Teste' }))
  await user.click(screen.getByRole('button', { name: 'Excluir cliente' }))
  await user.click(screen.getByRole('button', { name: 'Sim, excluir' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await repo.clients.list()).toEqual([])
})

test('Esc também grava nome e observações pendentes', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste'], db)
  render(<ClientsScreen />)
  await user.click(await screen.findByRole('button', { name: 'Ana Teste' }))
  const nome = screen.getByLabelText('Nome')
  await user.clear(nome)
  await user.type(nome, 'Ana Nova')
  await user.type(screen.getByLabelText('Observações'), 'urgente')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const [c] = await repo.clients.list()
  expect(c).toMatchObject({ name: 'Ana Nova', notes: 'urgente' })
})

test('valor do pedido e "A cobrar" na linha de quem está em Entregue', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste'], db)
  render(<ClientsScreen />)
  await user.click(await screen.findByRole('button', { name: 'Ana Teste' }))
  const dialog = screen.getByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: '+ Adicionar pedido' }))
  const valor = within(dialog).getByLabelText('Valor (R$, opcional)')
  await user.clear(valor)
  await user.type(valor, '150,50')
  expect(within(dialog).getByText(/Total dos pedidos:/)).toHaveTextContent('150,50')
  await user.click(within(dialog).getByRole('button', { name: 'Fechar' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.queryByText(/A cobrar/)).toBeNull()
  await user.selectOptions(screen.getByLabelText('Etapa de Ana Teste'), 'entregue')
  expect(await screen.findByText(/A cobrar/)).toHaveTextContent('150,50')
})
