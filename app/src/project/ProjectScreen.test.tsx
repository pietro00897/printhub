import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { buildItemsCalcInput, emptyForm, emptyItem, type QuoteContext } from '../quote/form'
import { buildQuoteRecord } from '../quote/record'
import { ProjectScreen } from './ProjectScreen'
import { projectFromQuote } from './record'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const form = { ...emptyForm(ctx), customer: 'Ana', description: 'Vaso', items: [{ ...emptyItem(ctx), hoursText: '2h', materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 40 }] }] }
const quote = buildQuoteRecord(form, ctx, calculateQuoteItems(buildItemsCalcInput(form, ctx)!))
const NOW = '2026-10-14T10:00:00.000Z'
const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

async function renderProject() {
  const project = projectFromQuote(quote)
  await repo.projects.save(project)
  render(
    <MemoryRouter initialEntries={[`/projeto/${project.id}`]}>
      <Routes>
        <Route path="/projeto/:id" element={<ProjectScreen />} />
        <Route path="/projetos" element={<p>Lista de projetos</p>} />
        <Route path="/orcamento/:id" element={<p>Orçamento</p>} />
      </Routes>
    </MemoryRouter>,
  )
  return project
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('projeto inexistente mostra o aviso', async () => {
  render(
    <MemoryRouter initialEntries={['/projeto/nada']}>
      <Routes><Route path="/projeto/:id" element={<ProjectScreen />} /></Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByText('Projeto não encontrado.')).toBeInTheDocument()
})

test('mostra o custo do projeto e o link do orçamento de origem', async () => {
  await repo.quotes.save(quote)
  await renderProject()
  expect(await screen.findByDisplayValue('Vaso')).toBeInTheDocument()
  expect(norm(screen.getByTestId('stat-Custo').textContent)).toMatch(/^R\$ \d/)
  expect(await screen.findByRole('link', { name: 'Abrir orçamento de origem' })).toHaveAttribute('href', `/orcamento/${quote.id}`)
})

test('#88: orçamento de origem excluído tira o link', async () => {
  await repo.quotes.save(quote)
  await renderProject()
  await screen.findByRole('link', { name: 'Abrir orçamento de origem' })
  await repo.quotes.remove(quote.id)
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Abrir orçamento de origem' })).toBeNull())
})

test('nome salva no blur', async () => {
  const p = await renderProject()
  const name = await screen.findByLabelText('Nome')
  await userEvent.clear(name)
  await userEvent.type(name, 'Novo nome')
  expect((await repo.projects.get(p.id))!.name).toBe('Vaso')
  await userEvent.tab()
  await waitFor(async () => expect((await repo.projects.get(p.id))!.name).toBe('Novo nome'))
})

test('adicionar peça e editar gramas muda o custo', async () => {
  const p = await renderProject()
  await screen.findByDisplayValue('Vaso')
  const before = screen.getByTestId('stat-Custo').textContent
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar peça' }))
  const gramas = await screen.findByLabelText('Gramas 1')
  await userEvent.clear(gramas)
  await userEvent.type(gramas, '100')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await waitFor(() => expect(screen.getByTestId('stat-Custo').textContent).not.toBe(before))
  expect((await repo.projects.get(p.id))!.parts).toHaveLength(2)
})

test('entregue congela: aviso, edição desabilitada e status continua habilitado', async () => {
  const p = await renderProject()
  await userEvent.selectOptions(await screen.findByLabelText('Status'), 'Entregue')
  expect(await screen.findByText('Projeto entregue: valores congelados. Mude o status para editar.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Adicionar peça' })).toBeDisabled()
  expect(screen.getByLabelText('Status')).toBeEnabled()
  expect((await repo.projects.get(p.id))!.snapshot).not.toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('Status'), 'Imprimindo')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Adicionar peça' })).toBeEnabled())
})

test('peça que falhou oferece +1 reimpressão', async () => {
  const p = await renderProject()
  await userEvent.selectOptions(await screen.findByLabelText('Status de Vaso'), 'Falhou')
  await userEvent.click(await screen.findByRole('button', { name: '+1 reimpressão' }))
  await waitFor(async () => expect((await repo.projects.get(p.id))!.parts[0].reprints).toBe(1))
  expect(await screen.findByText('×1 (+1)')).toBeInTheDocument()
})

test('remover peça pede confirmação', async () => {
  const p = await renderProject()
  await screen.findByDisplayValue('Vaso')
  await userEvent.click(screen.getByRole('button', { name: 'Remover' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await waitFor(async () => expect((await repo.projects.get(p.id))!.parts).toHaveLength(0))
})

test('excluir projeto remove do banco e volta para a lista', async () => {
  const p = await renderProject()
  await userEvent.click(await screen.findByRole('button', { name: 'Excluir projeto' }))
  await userEvent.click(within(document.body).getByRole('button', { name: 'Confirmar' }))
  expect(await screen.findByText('Lista de projetos')).toBeInTheDocument()
  expect(await repo.projects.get(p.id)).toBeUndefined()
})

test('remover peça solta os arquivos dela (partId null)', async () => {
  const p = projectFromQuote(quote)
  const partId = p.parts[0].id
  await repo.projects.save({
    ...p,
    parts: [{ ...p.parts[0], fileIds: ['f1'] }],
    files: [{ id: 'f1', name: 'x.stl', kind: 'stl', mime: '', sizeBytes: 1, thumbDataUrl: null, deviceId: 'd', partId, createdAt: NOW }],
  })
  render(
    <MemoryRouter initialEntries={[`/projeto/${p.id}`]}>
      <Routes><Route path="/projeto/:id" element={<ProjectScreen />} /></Routes>
    </MemoryRouter>,
  )
  await screen.findByDisplayValue('Vaso')
  await userEvent.click(within(screen.getByRole('region', { name: 'Peças' })).getByRole('button', { name: 'Remover' }))
  await userEvent.click(within(screen.getByRole('region', { name: 'Peças' })).getByRole('button', { name: 'Confirmar' }))
  await waitFor(async () => expect((await repo.projects.get(p.id))!.parts).toHaveLength(0))
  const saved = (await repo.projects.get(p.id))!
  expect(saved.files).toHaveLength(1)
  expect(saved.files[0].partId).toBeNull()
})

test('não congela sem snapshot: mantém o status e avisa', async () => {
  const p = projectFromQuote(quote)
  await repo.projects.save({ ...p, channelId: 'canal-inexistente' })
  render(
    <MemoryRouter initialEntries={[`/projeto/${p.id}`]}>
      <Routes><Route path="/projeto/:id" element={<ProjectScreen />} /></Routes>
    </MemoryRouter>,
  )
  await userEvent.selectOptions(await screen.findByLabelText('Status'), 'Entregue')
  expect(await screen.findByText('Não foi possível congelar: confira o canal de venda e a comissão em Config.')).toBeInTheDocument()
  expect((await repo.projects.get(p.id))!.status).toBe('approved')
})

async function seedSpool(g = 1000) {
  const { createSpools } = await import('../stock/stockService')
  const [s] = await createSpools({ filamentId: SEED_FILAMENTS[0].id, locationId: 'seed-location-casa-a', initialNetG: g, tareG: 200 })
  return s
}

test('marcar peça como Impressa salva o status e abre o diálogo de desconto', async () => {
  const spool = await seedSpool()
  const p = await renderProject()
  await userEvent.selectOptions(await screen.findByLabelText('Status de Vaso'), 'Impressa')
  await waitFor(async () => expect((await repo.projects.get(p.id))!.parts[0].status).toBe('printed'))
  expect(await screen.findByRole('form', { name: 'Descontar do estoque' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  await waitFor(async () => expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(1))
  const ev = (await repo.spoolEvents.list()).find((e) => e.kind === 'consume')!
  expect([ev.spoolId, ev.deltaG, ev.projectId]).toEqual([spool.id, 40, p.id])
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Descontar do estoque' })).toBeNull())
})

test('não abre o diálogo se a peça já tem desconto (sem desconto duplo)', async () => {
  const { deductForPart } = await import('../stock/stockService')
  const spool = await seedSpool()
  const p = await renderProject()
  const setStatus = (status: 'printed' | 'todo') =>
    repo.projects.update(p.id, (cur) => ({ ...cur, parts: cur.parts.map((x) => ({ ...x, status })) }))
  await setStatus('printed')
  await deductForPart(p.id, p.parts[0].id, [{ filamentId: SEED_FILAMENTS[0].id, grams: 40, spoolId: spool.id }])
  await setStatus('todo')
  await userEvent.selectOptions(await screen.findByLabelText('Status de Vaso'), 'Impressa')
  await waitFor(async () => expect((await repo.projects.get(p.id))!.parts[0].status).toBe('printed'))
  await new Promise((r) => setTimeout(r, 50))
  expect(screen.queryByRole('form', { name: 'Descontar do estoque' })).toBeNull()
})

test('o diálogo de desconto fecha se a peça sai de Impressa', async () => {
  await seedSpool()
  await renderProject()
  const status = await screen.findByLabelText('Status de Vaso')
  await userEvent.selectOptions(status, 'Impressa')
  expect(await screen.findByRole('form', { name: 'Descontar do estoque' })).toBeInTheDocument()
  await userEvent.selectOptions(status, 'A imprimir')
  await waitFor(() => expect(screen.queryByRole('form', { name: 'Descontar do estoque' })).toBeNull())
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(0)
})

test('o aviso de estorno some se a peça volta a Impressa', async () => {
  await seedSpool()
  await renderProject()
  const status = await screen.findByLabelText('Status de Vaso')
  await userEvent.selectOptions(status, 'Impressa')
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await waitFor(async () => expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(1))
  await userEvent.selectOptions(status, 'A imprimir')
  expect(await screen.findByText(/Estornar o desconto do estoque/)).toBeInTheDocument()
  await userEvent.selectOptions(status, 'Impressa')
  await waitFor(() => expect(screen.queryByText(/Estornar o desconto do estoque/)).toBeNull())
  expect(screen.queryByRole('form', { name: 'Descontar do estoque' })).toBeNull()
})

test('Pular não desconta', async () => {
  await seedSpool()
  await renderProject()
  await userEvent.selectOptions(await screen.findByLabelText('Status de Vaso'), 'Impressa')
  await userEvent.click(await screen.findByRole('button', { name: 'Pular' }))
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(0)
})

test('tirar a peça de Impressa oferece estornar o desconto', async () => {
  await seedSpool()
  await renderProject()
  await userEvent.selectOptions(await screen.findByLabelText('Status de Vaso'), 'Impressa')
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await waitFor(async () => expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(1))
  await userEvent.selectOptions(screen.getByLabelText('Status de Vaso'), 'A imprimir')
  expect(await screen.findByText(/Estornar o desconto do estoque \(40 g\)/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Estornar' }))
  await waitFor(async () => expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume' && !e.deleted)).toHaveLength(0))
})

test('Manter não estorna', async () => {
  await seedSpool()
  await renderProject()
  await userEvent.selectOptions(await screen.findByLabelText('Status de Vaso'), 'Impressa')
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await waitFor(async () => expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(1))
  await userEvent.selectOptions(screen.getByLabelText('Status de Vaso'), 'Falhou')
  await userEvent.click(await screen.findByRole('button', { name: 'Manter' }))
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume' && !e.deleted)).toHaveLength(1)
})

test('o aviso de estorno aparece dentro do item da peça afetada', async () => {
  await seedSpool()
  await renderProject()
  const status = await screen.findByLabelText('Status de Vaso')
  await userEvent.selectOptions(status, 'Impressa')
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await waitFor(async () => expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(1))
  await userEvent.selectOptions(status, 'A imprimir')
  const item = status.closest('li') as HTMLElement
  expect(await within(item).findByText(/Estornar o desconto do estoque \(40 g\)/)).toBeInTheDocument()
  expect(within(item).getByRole('button', { name: 'Estornar' })).toBeInTheDocument()
})

test('campos de dinheiro não pulam ao digitar rápido e gravam ao sair', async () => {
  // banco lento (celular): a gravação de cada tecla volta depois da tecla seguinte
  const update = repo.projects.update.bind(repo.projects)
  const slow = vi.spyOn(repo.projects, 'update').mockImplementation(async (...args) => {
    await new Promise((r) => setTimeout(r, 25))
    return update(...args)
  })
  const p = await renderProject()
  await screen.findByDisplayValue('Vaso')
  const frete = screen.getByLabelText('Frete')
  await userEvent.clear(frete)
  await userEvent.type(frete, '1234,56', { delay: 5 })
  expect(frete).toHaveValue('1234,56')
  const embalagem = screen.getByLabelText('Embalagem')
  await userEvent.click(embalagem)
  expect(frete).toHaveValue('1234,56')
  await waitFor(async () => expect((await repo.projects.get(p.id))!.shippingCents).toBe(123456))
  await userEvent.clear(embalagem)
  await userEvent.type(embalagem, '987', { delay: null })
  // gravações intermediárias que voltam do banco não reescrevem o texto
  await new Promise((r) => setTimeout(r, 700))
  await userEvent.type(embalagem, '5', { delay: null })
  expect(embalagem).toHaveValue('9875')
  await userEvent.tab()
  await waitFor(async () => expect((await repo.projects.get(p.id))!.packagingCents).toBe(987500))
  expect(embalagem).toHaveValue('9875,00')
  slow.mockRestore()
})

test('a peça mostra o rótulo Custo ao lado do valor', async () => {
  await renderProject()
  await screen.findByDisplayValue('Vaso')
  const parts = screen.getAllByText('Custo').filter((el) => el.closest('li'))
  expect(parts.length).toBeGreaterThan(0)
  expect(parts[0].nextElementSibling?.textContent).toMatch(/^R\$\s\d/)
})

test('trocar o nome do cliente desfaz o vínculo com o cliente cadastrado (volta a valer o nome)', async () => {
  const project = { ...projectFromQuote(quote), clientId: 'c1' }
  await repo.projects.save(project)
  render(
    <MemoryRouter initialEntries={[`/projeto/${project.id}`]}>
      <Routes><Route path="/projeto/:id" element={<ProjectScreen />} /></Routes>
    </MemoryRouter>,
  )
  const field = await screen.findByLabelText('Cliente')
  await userEvent.clear(field)
  await userEvent.type(field, 'Bruno')
  await userEvent.tab()
  await waitFor(async () => expect((await repo.projects.get(project.id))!.customer).toBe('Bruno'))
  expect((await repo.projects.get(project.id))!.clientId).toBeUndefined()
})
