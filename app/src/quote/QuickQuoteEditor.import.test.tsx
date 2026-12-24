import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { calculateQuote } from '../calc/calculateQuote'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Quote } from '../domain/types'
import type { QuoteContext } from './form'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { gcodeFile, tetraFile } from './testFixtures'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const column = () => screen.getByRole('heading', { level: 1 }).closest('header')!.parentElement as HTMLElement

test('o botão de arquivos aceita vários e inclui .stl e .obj', () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const input = screen.getByLabelText('Escolher arquivos')
  expect(input).toHaveAttribute('multiple')
  expect(input).toHaveAttribute('accept', '.gcode,.gco,.gx,.3mf,.stl,.obj')
})

test('um .gcode só preenche o item sem abrir a janela', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), gcodeFile())
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('um .stl abre a janela e Adicionar preenche o item com selo estimado', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  const dialog = await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(dialog).not.toBeInTheDocument()
  expect(screen.getByLabelText('Descrição')).toHaveValue('tetra')
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('83')
  expect(screen.getByText('1 item adicionado.')).toBeInTheDocument()
})

test('dois arquivos viram dois itens separados', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByRole('heading', { level: 3, name: 'peca' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'tetra' })).toBeInTheDocument()
  expect(screen.getByText('2 itens adicionados.')).toBeInTheDocument()
})

test('"Um item só" soma tudo num item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('radio', { name: /Um item só/ }))
  await userEvent.clear(screen.getByLabelText('Nome do item'))
  await userEvent.type(screen.getByLabelText('Nome do item'), 'Kit')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByLabelText('Descrição')).toHaveValue('Kit')
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('133') // 50 + 83
})

test('Cancelar não muda o orçamento', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('0')
})

test('com 2 itens aparece o botão Importar arquivos (vários)', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  const input = screen.getByLabelText('Importar arquivos')
  expect(input).toHaveAttribute('multiple')
  await userEvent.upload(input, [gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4)
})

test('arquivo fatiado de um bloco ainda preenche só aquele item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  await userEvent.upload(screen.getByLabelText('Arquivos de Item 2'), gcodeFile())
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.getAllByLabelText('Gramas 1')[0]).toHaveValue('0')
  expect(screen.getAllByLabelText('Gramas 1')[1]).toHaveValue('50')
})

test('arrastar 3 arquivos mostra a camada; soltar abre a janela', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const dt = { types: ['Files'], items: [{}, {}, {}], files: [gcodeFile(), tetraFile()] }
  fireEvent.dragEnter(column(), { dataTransfer: dt })
  expect(screen.getByText('Solte para importar 3 arquivos')).toBeInTheDocument()
  fireEvent.dragLeave(column(), { dataTransfer: dt })
  expect(screen.queryByText(/Solte para importar/)).toBeNull()
  fireEvent.dragEnter(column(), { dataTransfer: dt })
  fireEvent.drop(column(), { dataTransfer: dt })
  expect(await screen.findByRole('dialog', { name: 'Importar arquivos' })).toBeInTheDocument()
  expect(screen.queryByText(/Solte para importar/)).toBeNull()
})

test('orçamento congelado não mostra a camada nem abre a janela', () => {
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
  const dt = { types: ['Files'], items: [{}], files: [gcodeFile(), tetraFile()] }
  fireEvent.dragEnter(column(), { dataTransfer: dt })
  expect(screen.queryByText(/Solte para importar/)).toBeNull()
  fireEvent.drop(column(), { dataTransfer: dt })
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('soltar arquivo fora da coluna não deixa o navegador abrir o arquivo (e não importa nada)', () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const dt = { types: ['Files'], items: [{}], files: [gcodeFile()] }
  const over = fireEvent.dragOver(document.body, { dataTransfer: dt })
  const drop = fireEvent.drop(document.body, { dataTransfer: dt })
  expect(over).toBe(false) // preventDefault chamado
  expect(drop).toBe(false)
  expect(screen.queryByRole('dialog')).toBeNull()
})

const slow = { ...TEST_PRINTERS[0], gramsPerHour: 10 }
const fast = { ...TEST_PRINTERS[1], gramsPerHour: 30 }
const twoPrinters: QuoteContext = { ...ctx, printers: [slow, fast] }

test('trocar a impressora de um item estimado recalcula o tempo', async () => {
  render(<QuickQuoteEditor ctx={twoPrinters} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByLabelText(/^Tempo de impressão/)).toHaveValue('8h18') // 83 g / 10 g/h
  await userEvent.selectOptions(screen.getByLabelText('Impressora'), fast.id)
  expect(screen.getByLabelText(/^Tempo de impressão/)).toHaveValue('2h46') // 83 g / 30 g/h
  expect(screen.getByText('estimado')).toBeInTheDocument()
})

test('trocar a impressora de um item fatiado mantém o tempo', async () => {
  render(<QuickQuoteEditor ctx={twoPrinters} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), gcodeFile())
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Impressora'), fast.id)
  expect(screen.getByLabelText(/^Tempo de impressão/)).toHaveValue('2h00')
})
