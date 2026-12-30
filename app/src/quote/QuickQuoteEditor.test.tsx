import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Quote } from '../domain/types'
import { calculateQuote } from '../calc/calculateQuote'
import type { QuoteContext } from './form'
import { PARSE_WARNING_LABELS } from '../parser/types'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

test('preço é recalculado ao digitar', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.type(screen.getByLabelText('Gramas 1'), '100')
  await userEvent.type(screen.getByLabelText(/^Tempo de impressão/), '5h')
  // AD5X: 1000 + 54 + 550 = 1604 × 1,1 = 1764,4 + 200 = 1964,4 × 1,6 = 3143,04
  expect(norm(screen.getByTestId('stat-Preço sugerido').textContent)).toBe('R$ 31,43')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('arquivo fatiado preenche os campos', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const file = new File(['; total estimated time: 2h 0m 0s\n; filament used [g] = 50\n; printer_model = Elegoo Neptune 4 Pro\n'], 'peca.gcode')
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), file)
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('50')
  expect(screen.getByLabelText('Impressora')).toHaveValue('seed-printer-n4pro')
})

test('orçamento enviado fica congelado', () => {
  const breakdown = calculateQuote({
    materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
    printer: TEST_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  const quote: Quote = {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: TEST_PRINTERS[0].id,
    printHours: 1, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }],
    overrides: {}, finalPriceCents: 9900, status: 'sent', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false,
    snapshot: { breakdown, printerName: '', channelName: '', materials: [], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0 },
  }
  render(<QuickQuoteEditor ctx={ctx} initial={quote} />)
  expect(screen.getByRole('status')).toHaveTextContent('valores congelados')
  expect(screen.getByLabelText('Cliente')).toBeDisabled()
  expect(norm(screen.getByTestId('stat-Preço final').textContent)).toBe('R$ 99,00')
})

test('rascunho com filamento arquivado continua mostrando esse filamento', () => {
  const archived = { ...SEED_FILAMENTS[0], id: 'old', colorName: 'Antigo', archived: true }
  const archCtx: QuoteContext = { ...ctx, filaments: [...SEED_FILAMENTS, archived] }
  const quote: Quote = {
    id: 'q2', customer: 'Bia', description: 'Copo', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: TEST_PRINTERS[0].id,
    printHours: 1, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: 'old', grams: 10 }],
    overrides: {}, finalPriceCents: null, status: 'draft', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false, snapshot: null,
  }
  render(<QuickQuoteEditor ctx={archCtx} initial={quote} />)
  const select = screen.getByLabelText('Filamento 1') as HTMLSelectElement
  expect(select.value).toBe('old')
  expect(select.selectedOptions[0].textContent).toContain('arquivado')
})

test('arquivo sem metadados mostra o aviso de tempo não encontrado', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), new File(['; nada\n'], 'vazio.gcode'))
  expect(await screen.findByText(PARSE_WARNING_LABELS['hours-not-found'])).toBeInTheDocument()
})

test('focar e sair do preço final não fixa o preço', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.type(screen.getByLabelText('Gramas 1'), '100')
  await userEvent.type(screen.getByLabelText(/^Tempo de impressão/), '5h')
  await userEvent.click(screen.getByLabelText('Preço final'))
  await userEvent.tab()
  await userEvent.type(screen.getByLabelText('Gramas 1'), '0')
  const suggested = norm(screen.getByTestId('stat-Preço sugerido').textContent)
  expect(suggested).not.toBe('R$ 31,43')
  expect((screen.getByLabelText('Preço final') as HTMLInputElement).value).toBe(suggested.replace('R$ ', ''))
  expect(screen.queryByRole('button', { name: 'Voltar ao preço sugerido' })).toBeNull()
})

async function fillItem(index: number, hours: string, grams: string) {
  await userEvent.type(screen.getAllByLabelText(/^Tempo de impressão/)[index], hours)
  await userEvent.type(screen.getAllByLabelText('Gramas 1')[index], grams)
}
const money = (s: string) => Number(s.replace(/[^\d,]/g, '').replace(',', '.'))
const subtotals = () => screen.getAllByText(/^Subtotal$/).map((el) => money(el.nextElementSibling!.textContent ?? ''))

test('adicionar item mostra dois blocos com nome e o total soma os subtotais', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  expect(screen.queryByRole('textbox', { name: 'Nome do item' })).toBeNull()
  await fillItem(0, '5h', '100')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  expect(screen.getAllByRole('textbox', { name: 'Nome do item' })).toHaveLength(2)
  expect(screen.getAllByRole('textbox', { name: 'Nome do item' })[1]).toHaveFocus()
  expect(screen.getByRole('heading', { level: 2, name: 'Itens' })).toBeInTheDocument()
  await fillItem(1, '2h', '40')
  const subs = subtotals()
  const total = money(screen.getByTestId('stat-Preço sugerido').textContent ?? '')
  expect(subs).toHaveLength(2)
  expect(subs[0] + subs[1]).toBeCloseTo(total, 1)
  expect(screen.queryByTestId('stat-Preço final')).toBeNull()
})

test('editar o unitário de um item muda o total', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await fillItem(0, '5h', '100')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  await fillItem(1, '2h', '40')
  const unit = screen.getAllByLabelText('Unitário')[1]
  await userEvent.clear(unit)
  await userEvent.type(unit, '50,00')
  await userEvent.tab()
  expect(subtotals()[1]).toBe(50)
  expect(screen.getByRole('button', { name: 'Voltar ao preço sugerido' })).toBeInTheDocument()
})

test('remover item volta ao modo de 1 item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  await userEvent.click(screen.getByRole('button', { name: 'Remover Item 2' }))
  expect(screen.queryByRole('textbox', { name: 'Nome do item' })).toBeNull()
  expect(screen.getByLabelText('Preço final')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 2, name: 'A peça' })).toBeInTheDocument()
})

test('com 1 item a tela é a de hoje', () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  expect(screen.queryByRole('textbox', { name: 'Nome do item' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Remover Item/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Adicionar item' })).toBeInTheDocument()
  expect(screen.getByLabelText('Preço final')).toBeInTheDocument()
  // Antes as horas de mão de obra ficavam nos Ajustes; agora o acabamento (min) fica à vista na peça.
  expect(screen.getByLabelText('Acabamento, em minutos por unidade')).toBeInTheDocument()
  expect(screen.queryByLabelText('Horas de mão de obra')).toBeNull()
})

test('avisos identificam o item quando há vários', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await fillItem(0, '5h', '100')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  await userEvent.type(screen.getAllByRole('textbox', { name: 'Nome do item' })[1], 'Tampa')
  const list = screen.getByRole('list', { name: 'Avisos' })
  expect(list).toHaveTextContent('Tampa: Tempo de impressão zerado.')
  expect(list).toHaveTextContent('Tampa: Há filamento com 0 g.')
  expect(list).not.toHaveTextContent('Item 1:')
})

test('arquivo fatiado de um bloco preenche só aquele item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  const file = new File(['; total estimated time: 2h 0m 0s\n; filament used [g] = 50\n'], 'peca.gcode')
  await userEvent.upload(screen.getByLabelText('Arquivos de Item 2'), file)
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.getAllByLabelText('Gramas 1')[0]).toHaveValue('0')
  expect(screen.getAllByLabelText('Gramas 1')[1]).toHaveValue('50')
})

test('orçamento congelado de vários itens mostra os valores do snapshot', () => {
  const b = calculateQuote({
    materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
    printer: TEST_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  const mk = (id: string, name: string) => ({ id, name, printerId: TEST_PRINTERS[0].id, printHours: 1, laborHours: 0, quantity: 1, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }], unitPriceCents: null })
  const snapItem = (itemId: string, name: string, unit: number) => ({ itemId, name, printerName: '', quantity: 1, materials: [], costCents: 1000, unitPriceCents: unit, subtotalCents: unit })
  const quote: Quote = {
    id: 'q3', customer: 'Ana', description: 'Kit', channelId: SEED_CHANNELS[0].id, items: [mk('a', 'Vaso'), mk('b', 'Tampa')],
    packagingCents: 0, shippingCents: 0, overrides: {}, status: 'sent', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false,
    snapshot: { breakdown: { ...b, finalPriceCents: 12345 }, items: [snapItem('a', 'Vaso', 7777), snapItem('b', 'Tampa', 4568)], channelName: '', energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0 },
  }
  render(<QuickQuoteEditor ctx={ctx} initial={quote} />)
  expect(screen.getAllByLabelText('Unitário').map((el) => (el as HTMLInputElement).value)).toEqual(['77,77', '45,68'])
  expect(screen.getByRole('button', { name: 'Adicionar item' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Remover Vaso' })).toBeDisabled()
})

test('rascunho com snapshot antigo mostra os subtotais ao vivo, não os do snapshot', async () => {
  const b = calculateQuote({
    materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
    printer: TEST_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  const mk = (id: string, name: string) => ({ id, name, printerId: TEST_PRINTERS[0].id, printHours: 1, laborHours: 0, quantity: 1, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }], unitPriceCents: null })
  const snapItem = (itemId: string) => ({ itemId, name: '', printerName: '', quantity: 1, materials: [], costCents: 1, unitPriceCents: 99999, subtotalCents: 99999 })
  const quote: Quote = {
    id: 'q4', customer: 'Ana', description: 'Kit', channelId: SEED_CHANNELS[0].id, items: [mk('a', 'Vaso'), mk('b', 'Tampa')],
    packagingCents: 0, shippingCents: 0, overrides: {}, status: 'draft', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false,
    snapshot: { breakdown: b, items: [snapItem('a'), snapItem('b')], channelName: '', energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0 },
  }
  render(<QuickQuoteEditor ctx={ctx} initial={quote} />)
  expect(subtotals().every((s) => s < 999)).toBe(true)
})

test('adicionar item semeia o nome do primeiro item com a descrição', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.type(screen.getByLabelText('Descrição'), 'Vaso')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  expect(screen.getAllByRole('textbox', { name: 'Nome do item' })[0]).toHaveValue('Vaso')
  expect(screen.getByRole('heading', { level: 3, name: 'Vaso' })).toBeInTheDocument()
})

test('título de orçamento com vários itens e sem descrição resume os itens', () => {
  const mk = (id: string, name: string) => ({ id, name, printerId: TEST_PRINTERS[0].id, printHours: 1, laborHours: 0, quantity: 1, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }], unitPriceCents: null })
  const quote: Quote = {
    id: 'q3', customer: 'Cae', description: '', channelId: SEED_CHANNELS[0].id, packagingCents: 0, shippingCents: 0,
    overrides: {}, items: [mk('i1', 'Pé'), mk('i2', 'Tampa')], status: 'draft', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false, snapshot: null,
  }
  render(<QuickQuoteEditor ctx={ctx} initial={quote} />)
  expect(screen.getByText('Pé e mais 1 item')).toBeInTheDocument()
})

// Proteção contra a regressão da rolagem lateral a 360 px (VZ6): o jsdom não mede layout.
test('lista de itens usa coluna única com minmax(0,1fr) para não estourar a largura', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  const list = screen.getAllByRole('heading', { level: 3 })[0].closest('section')!.parentElement!
  expect(list).toHaveClass('grid', 'grid-cols-1')
})

test('orçamento em branco pede tempo e gramas em vez de mostrar R$ 3,20', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  expect(screen.getByTestId('price-pending')).toHaveTextContent('Preencha tempo e gramas')
  expect(screen.queryByTestId('no-labor')).toBeNull()
  await userEvent.type(screen.getByLabelText('Gramas 1'), '100')
  expect(screen.queryByTestId('price-pending')).toBeNull()
})

test('preço final digitado com quantidade 3 ou 7 fica exatamente como digitado', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.type(screen.getByLabelText('Gramas 1'), '100')
  await userEvent.type(screen.getByLabelText(/^Tempo de impressão/), '5h')
  for (const qty of ['3', '7']) {
    const quantity = screen.getByLabelText('Quantidade')
    await userEvent.clear(quantity)
    await userEvent.type(quantity, qty)
    const field = screen.getByLabelText('Preço final')
    await userEvent.clear(field)
    await userEvent.type(field, '100,00')
    await userEvent.tab()
    expect(screen.getByLabelText('Preço final')).toHaveValue('100,00')
    expect(screen.getByText('Preço R$ 100,00', { normalizer: (s) => s.replace(/\s/g, ' ') })).toBeInTheDocument()
  }
})

test('sem mão de obra, "Incluir acabamento" foca o campo de acabamento (min)', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.type(screen.getByLabelText('Gramas 1'), '100')
  await userEvent.click(screen.getByRole('button', { name: 'Incluir acabamento' }))
  const field = screen.getByLabelText('Acabamento, em minutos por unidade')
  expect(field).toHaveFocus()
  await userEvent.clear(field)
  await userEvent.type(field, '15')
  expect(screen.queryByTestId('no-labor')).toBeNull()
})

test('com vários itens, "Incluir acabamento" foca o acabamento do 1º item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.type(screen.getByLabelText('Gramas 1'), '100')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  await userEvent.click(screen.getByRole('button', { name: 'Incluir acabamento' }))
  expect(screen.getAllByLabelText('Acabamento, em minutos por unidade')[0]).toHaveFocus()
})

test('orçamento enviado explica como corrigir', () => {
  const breakdown = calculateQuote({
    materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
    printer: TEST_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  const quote: Quote = {
    id: 'q9', customer: 'Ana', description: 'Vaso', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: TEST_PRINTERS[0].id,
    printHours: 1, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }],
    overrides: {}, finalPriceCents: 9900, status: 'sent', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false,
    snapshot: { breakdown, printerName: '', channelName: '', materials: [], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0 },
  }
  render(<QuickQuoteEditor ctx={ctx} initial={quote} />)
  expect(screen.getByRole('status')).toHaveTextContent('Errou algo? Use Duplicar para editar e mandar de novo.')
  expect(screen.queryByTestId('no-labor')).toBeNull()
})
