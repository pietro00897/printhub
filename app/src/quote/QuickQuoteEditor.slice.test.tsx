import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { calculateQuote } from '../calc/calculateQuote'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, Job, Quote } from '../domain/types'
import type { QuoteContext } from './form'

const h = vi.hoisted(() => ({ emit: null as ((job: unknown) => void) | null, createSliceJob: vi.fn(), cancelJob: vi.fn() }))
vi.mock('../agents/jobsClient', () => ({
  createSliceJob: h.createSliceJob,
  cancelJob: h.cancelJob,
  downloadUrl: vi.fn(),
  getJob: vi.fn(),
  watchJob: vi.fn((_id: string, cb: (job: unknown) => void) => { h.emit = cb; return () => {} }),
}))
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { tetraFile } from './testFixtures'

const agent: Agent = {
  id: 'a1', name: 'PC-Oficina', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca', 'slice:orca-flashforge'],
  presets: {}, paused: false, lastSeen: new Date().toISOString(), createdAt: '',
}
const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const job = (patch: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'slice', status: 'queued', requires: 'slice:orca-flashforge',
  payload: { slicer: 'orca-flashforge', inputPath: 'p', fileName: 'tetra.stl', machine: '', process: '', filaments: [], plate: 0 },
  result: null, error: null, agentId: 'a1', attempts: 0, createdAt: new Date().toISOString(), claimedAt: null, heartbeatAt: null, finishedAt: null, ...patch,
})
const done = job({ status: 'done', result: { parsed: { hours: 3, materials: [{ grams: 42 }], warnings: [] }, outputPath: 'o', outputName: 'o.gcode.3mf', log: [] } })

beforeEach(() => {
  vi.clearAllMocks()
  h.createSliceJob.mockResolvedValue(job())
  h.cancelJob.mockResolvedValue(undefined)
})

async function importTetra() {
  render(<QuickQuoteEditor ctx={ctx} agents={[agent]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
}

function estimatedQuote(status: Quote['status']): Quote {
  const breakdown = calculateQuote({
    materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
    printer: SEED_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  return {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: SEED_PRINTERS[0].id,
    printHours: 1, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }],
    items: [{
      id: 'it1', name: 'Vaso', printerId: SEED_PRINTERS[0].id, printHours: 1, laborHours: 0, quantity: 1,
      materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }], unitPriceCents: null, estimated: true,
    }],
    overrides: {}, finalPriceCents: 9900, status, publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false,
    snapshot: { breakdown, printerName: '', channelName: '', materials: [], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0 },
  }
}

test('Fatiar no agente no item: o resultado tira o selo e troca peso e tempo', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(h.createSliceJob).toHaveBeenCalledOnce()
  expect(h.createSliceJob.mock.calls[0][0].name).toBe('tetra.stl')
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(done))
  expect(await screen.findByDisplayValue('3h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('42')
  expect(screen.queryByText('estimado')).toBeNull()
})

test('Fatiar na janela não bloqueia Adicionar: o resultado chega ao item depois', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  await screen.findByText('Na fila (aguardando agente)')
  expect(screen.getByRole('button', { name: 'Adicionar ao orçamento' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  act(() => h.emit?.(done))
  expect(await screen.findByDisplayValue('3h00')).toBeInTheDocument()
  expect(screen.queryByText('estimado')).toBeNull()
})

test('resultado que chega com a janela aberta entra exato no Adicionar', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(done))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(await screen.findByDisplayValue('3h00')).toBeInTheDocument()
  expect(screen.queryByText('estimado')).toBeNull()
})

test('editar os gramas de um item estimado tira o selo', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByText('estimado')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Gramas 1'), '0')
  expect(screen.queryByText('estimado')).toBeNull()
})

test('sem agente com o fatiador, o botão fica desativado com o motivo', async () => {
  render(<QuickQuoteEditor ctx={ctx} agents={[]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toBeDisabled()
  expect(screen.getByText(/Nenhum agente com Orca-Flashforge visto nas últimas 24 h/)).toBeInTheDocument()
})

test('falha do agente mostra o erro e Tentar de novo; o selo continua', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(job({ status: 'failed', error: 'Orca fechou' })))
  expect(await screen.findByRole('alert')).toHaveTextContent('O fatiamento falhou: Orca fechou.')
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
  expect(screen.getByText('estimado')).toBeInTheDocument()
})

test('remover o item descarta o job de fatiamento', async () => {
  render(<QuickQuoteEditor ctx={ctx} agents={[agent]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [tetraFile('a.stl'), tetraFile('b.stl')])
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  await userEvent.click(screen.getAllByRole('button', { name: 'Fatiar no agente' })[0])
  await screen.findByText('Na fila (aguardando agente)')
  await userEvent.click(screen.getByRole('button', { name: 'Remover a' }))
  expect(h.cancelJob).toHaveBeenCalledWith('j1')
  expect(screen.queryByText('Na fila (aguardando agente)')).toBeNull()
})

test('um item só com vários arquivos não tem Fatiar no agente e explica', async () => {
  render(<QuickQuoteEditor ctx={ctx} agents={[agent]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [tetraFile('a.stl'), tetraFile('b.stl')])
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await userEvent.click(screen.getByRole('radio', { name: 'Um item só' }))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Fatiar no agente' })).toBeNull()
  expect(screen.getByText(/Para o valor exato, fatie o conjunto no fatiador\./)).toBeInTheDocument()
})

test('item estimado de um orçamento reaberto mostra o selo, mas sem Fatiar no agente', () => {
  render(<QuickQuoteEditor ctx={ctx} agents={[agent]} initial={{ ...estimatedQuote('draft'), snapshot: null }} />)
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Fatiar no agente' })).toBeNull()
})

test('orçamento congelado mostra o selo e não oferece fatiar', () => {
  render(<QuickQuoteEditor ctx={ctx} agents={[agent]} initial={estimatedQuote('sent')} />)
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Fatiar no agente' })).toBeNull()
  expect(screen.getByLabelText('Gramas 1')).toBeDisabled()
})

test('cancelar a janela durante o envio cancela o job criado depois e não registra watcher', async () => {
  let resolve!: (j: Job) => void
  h.createSliceJob.mockReturnValue(new Promise<Job>((r) => { resolve = r }))
  h.emit = null
  render(<QuickQuoteEditor ctx={ctx} agents={[agent]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await userEvent.click(await screen.findByRole('button', { name: 'Fatiar no agente' }))
  await screen.findByText('Enviando…')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await act(async () => resolve(job()))
  expect(h.cancelJob).toHaveBeenCalledWith('j1')
  expect(h.emit).toBeNull()
})
