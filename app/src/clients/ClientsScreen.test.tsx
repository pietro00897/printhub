import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { seedTestData } from '../test/fixtures'
import { addClients } from './clients'
import { ClientsScreen } from './ClientsScreen'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

function OpenedProject() {
  return <p>Projeto {useParams().id}</p>
}

// A ficha do cliente tem links para projetos e orçamentos: precisa de rotas.
function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/clientes']}>
      <Routes>
        <Route path="/clientes" element={<ClientsScreen />} />
        <Route path="/projeto/:id" element={<OpenedProject />} />
      </Routes>
    </MemoryRouter>,
  )
}

/** Cliente com um pedido antigo (de antes da unificação com Projetos). */
async function withOldOrder(valueCents?: number) {
  await addClients(['Ana Teste'], db)
  const [c] = await repo.clients.list()
  await repo.clients.update(c.id, (x) => ({ ...x, orders: [{ id: 'o1', title: 'Chaveiros', total: 100, delivered: 45, ...(valueCents ? { valueCents } : {}) }] }))
  return c.id
}

const rowNames = () => within(screen.getByRole('list', { name: 'Clientes por prioridade' })).getAllByRole('listitem').map((li) => li.querySelector('button[title]:not([title="Arrastar"])')?.textContent)

test('vazio mostra a chamada e colar lista adiciona um por linha em Orçamento', async () => {
  const user = userEvent.setup()
  renderScreen()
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
  renderScreen()
  await user.type(await screen.findByLabelText('Nome do novo cliente'), 'Carla Teste{Enter}')
  await waitFor(() => expect(rowNames()).toEqual(['Carla Teste']))
  expect(screen.getByLabelText('Nome do novo cliente')).toHaveValue('')
})

test('Pago some da lista, vai para Pagos, pode desfazer e voltar ao topo', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste', 'Bruno Teste'], db)
  renderScreen()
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
  renderScreen()
  await screen.findByText('Ana Teste')
  expect(screen.getByText('2 na lista')).toBeInTheDocument()
  await user.selectOptions(screen.getByLabelText('Etapa de Ana Teste'), 'entregue')
  expect(await screen.findByText('2 na lista · 1 a cobrar')).toBeInTheDocument()
})

test('botões Subir/Descer e teclado na alça mudam a ordem e persistem', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste', 'Bruno Teste', 'Carla Teste'], db)
  renderScreen()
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

test('o pop-up mostra o pedido antigo só leitura e guarda observações', async () => {
  const user = userEvent.setup()
  await seedTestData(db)
  await withOldOrder()
  renderScreen()
  expect(await screen.findByText('45 de 100')).toBeInTheDocument() // resumo na linha continua
  await user.click(screen.getByRole('button', { name: 'Ana Teste' }))
  const dialog = screen.getByRole('dialog')
  const old = await within(dialog).findByRole('list', { name: 'Pedidos antigos' })
  expect(within(old).getByText('Chaveiros')).toBeInTheDocument()
  expect(within(old).getByText('45 de 100 entregues')).toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: '+ Adicionar pedido' })).toBeNull()
  await user.type(within(dialog).getByLabelText('Observações'), 'prefere preto')
  await user.click(within(dialog).getByRole('button', { name: 'Fechar' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const [c] = await repo.clients.list()
  expect(c.orders).toMatchObject([{ title: 'Chaveiros', total: 100, delivered: 45 }])
  expect(c.notes).toBe('prefere preto')
})

test('Transformar em projeto fecha a ficha, abre o projeto e mantém o pedido guardado', async () => {
  const user = userEvent.setup()
  await seedTestData(db)
  const id = await withOldOrder(15050)
  renderScreen()
  await user.click(await screen.findByRole('button', { name: 'Ana Teste' }))
  await user.click(await within(screen.getByRole('dialog')).findByRole('button', { name: 'Transformar em projeto' }))
  expect(await screen.findByText('Projeto pedido:o1')).toBeInTheDocument()
  const c = (await repo.clients.get(id))!
  expect(c.orders).toEqual([{ id: 'o1', title: 'Chaveiros', total: 100, delivered: 45, valueCents: 15050, projectId: 'pedido:o1' }])
  expect(await repo.projects.get('pedido:o1')).toMatchObject({ customer: 'Ana Teste', clientId: id, finalPriceCents: 15050 })
})

test('excluir cliente pede confirmação', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste'], db)
  renderScreen()
  await user.click(await screen.findByRole('button', { name: 'Ana Teste' }))
  await user.click(screen.getByRole('button', { name: 'Excluir cliente' }))
  await user.click(screen.getByRole('button', { name: 'Sim, excluir' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await repo.clients.list()).toEqual([])
})

test('Esc também grava nome e observações pendentes', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste'], db)
  renderScreen()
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

test('valor do pedido antigo e "A cobrar" na linha de quem está em Entregue', async () => {
  const user = userEvent.setup()
  await withOldOrder(15050)
  renderScreen()
  await screen.findByRole('button', { name: 'Ana Teste' })
  expect(screen.queryByText(/A cobrar/)).toBeNull()
  await user.selectOptions(screen.getByLabelText('Etapa de Ana Teste'), 'entregue')
  expect(await screen.findByText(/A cobrar/)).toHaveTextContent('150,50')
})

test('nome que já existe no campo Adicionar não duplica: avisa e oferece abrir o existente', async () => {
  await addClients(['Ana Teste'], db)
  const user = userEvent.setup()
  renderScreen()
  await screen.findByRole('button', { name: 'Ana Teste' })
  await user.type(screen.getByLabelText('Nome do novo cliente'), '  ána  TESTE {Enter}')
  expect(await screen.findByText('Ana Teste já está na lista. Não criei outro.')).toBeInTheDocument()
  expect(screen.getByLabelText('Nome do novo cliente')).toHaveValue('')
  expect(await repo.clients.list()).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Abrir Ana Teste' }))
  expect(within(screen.getByRole('dialog')).getByDisplayValue('Ana Teste')).toBeInTheDocument()
})

test('WhatsApp do cliente: grava ao sair do campo, avisa número incompleto e não sugere o número da própria pessoa', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste'], db)
  renderScreen()
  await user.click(await screen.findByRole('button', { name: 'Ana Teste' }))
  const tel = screen.getByLabelText('WhatsApp (opcional)')
  expect(tel).toHaveAttribute('type', 'tel')
  expect(tel).toHaveAttribute('autocomplete', 'off')
  await user.type(tel, '9999')
  expect(tel).toHaveAttribute('aria-invalid', 'true')
  expect(tel).toHaveAccessibleDescription(/Número incompleto/)
  await user.clear(tel)
  await user.type(tel, '(32) 99999-1234')
  expect(tel).not.toHaveAttribute('aria-invalid')
  await user.tab()
  await waitFor(async () => expect((await repo.clients.list())[0].phone).toBe('(32) 99999-1234'))
})
