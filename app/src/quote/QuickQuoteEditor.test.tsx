import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Quote } from '../domain/types'
import { calculateQuote } from '../calc/calculateQuote'
import type { QuoteContext } from './form'
import { PARSE_WARNING_LABELS } from '../parser/types'
import { QuickQuoteEditor } from './QuickQuoteEditor'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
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
  await userEvent.upload(screen.getByLabelText('Arquivo fatiado'), file)
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('50')
  expect(screen.getByLabelText('Impressora')).toHaveValue('seed-printer-n4pro')
})

test('orçamento enviado fica congelado', () => {
  const breakdown = calculateQuote({
    materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
    printer: SEED_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  const quote: Quote = {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: SEED_PRINTERS[0].id,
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
    id: 'q2', customer: 'Bia', description: 'Copo', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: SEED_PRINTERS[0].id,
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
  await userEvent.upload(screen.getByLabelText('Arquivo fatiado'), new File(['; nada\n'], 'vazio.gcode'))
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
