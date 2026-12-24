import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { calculateQuote } from '../calc/calculateQuote'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, Job, Quote } from '../domain/types'
import type { QuoteContext } from './form'

const h = vi.hoisted(() => ({ emit: null as ((job: unknown) => void) | null, createSliceJob: vi.fn(), createSliceSetJob: vi.fn(), cancelJob: vi.fn() }))
vi.mock('../agents/jobsClient', () => ({
  createSliceJob: h.createSliceJob,
  createSliceSetJob: h.createSliceSetJob,
  cancelJob: h.cancelJob,
  downloadUrl: vi.fn(),
  getJob: vi.fn(),
  watchJob: vi.fn((_id: string, cb: (job: unknown) => void) => { h.emit = cb; return () => {} }),
}))
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { gcodeFile, tetraFile } from './testFixtures'
import { TEST_PRINTERS } from '../test/fixtures'

const agent: Agent = {
  id: 'a1', name: 'PC-Oficina', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca', 'slice:orca-flashforge'],
  presets: {}, paused: false, lastSeen: new Date().toISOString(), createdAt: '',
}
const agentMulti: Agent = { ...agent, id: 'a2', name: 'PC-Nova', capabilities: ['slice:orca', 'slice:orca-flashforge', 'slice-multi:orca', 'slice-multi:orca-flashforge'] }
const PRESETS = { machine: 'M', process: 'P' }
const withPresets = TEST_PRINTERS.map((p) => ({ ...p, slicePresets: PRESETS }))
const ctx: QuoteContext = { printers: withPresets, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const job = (patch: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'slice', status: 'queued', requires: 'slice:orca-flashforge',
  payload: { slicer: 'orca-flashforge', inputPath: 'p', fileName: 'tetra.stl', machine: '', process: '', filaments: [], plate: 0 },
  result: null, error: null, agentId: 'a1', attempts: 0, createdAt: new Date().toISOString(), claimedAt: null, heartbeatAt: null, finishedAt: null, ...patch,
})
const done = job({ status: 'done', result: { parsed: { hours: 3, materials: [{ grams: 42 }], warnings: [] }, outputPath: 'o', outputName: 'o.gcode.3mf', log: [] } })

beforeEach(() => {
  vi.clearAllMocks()
  h.createSliceJob.mockResolvedValue(job())
  h.createSliceSetJob.mockResolvedValue(job({ requires: 'slice-multi:orca-flashforge' }))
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
    printer: TEST_PRINTERS[0], channel: SEED_CHANNELS[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
  })
  return {
    id: 'q1', customer: 'Ana', description: 'Vaso', quantity: 1, channelId: SEED_CHANNELS[0].id, printerId: TEST_PRINTERS[0].id,
    printHours: 1, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: SEED_FILAMENTS[0].id, grams: 10 }],
    items: [{
      id: 'it1', name: 'Vaso', printerId: TEST_PRINTERS[0].id, printHours: 1, laborHours: 0, quantity: 1,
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
  expect(screen.getByRole('button', { name: /^Tentar de novo/ })).toBeInTheDocument()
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

async function importKit(agents: Agent[], files: File[], copies: Record<string, number> = {}, c: QuoteContext = ctx) {
  render(<QuickQuoteEditor ctx={c} agents={agents} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), files)
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await userEvent.click(screen.getByRole('radio', { name: 'Um item só' }))
  await userEvent.clear(screen.getByLabelText('Nome do item'))
  await userEvent.type(screen.getByLabelText('Nome do item'), 'Kit')
  for (const [name, n] of Object.entries(copies)) {
    await userEvent.clear(screen.getByLabelText(`Quantidade de ${name}`))
    await userEvent.type(screen.getByLabelText(`Quantidade de ${name}`), String(n))
  }
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.queryByRole('dialog')).toBeNull()
}
const mesaDone = job({ status: 'done', requires: 'slice-multi:orca-flashforge', result: { parsed: { hours: 5, materials: [{ grams: 100 }], warnings: [] }, outputPath: 'o', outputName: 'o.gcode.3mf', log: [] } })

test('um item só: mostra arquivos e peças, lista as peças e oferece Fatiar a mesa', async () => {
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')], { 'b.stl': 2 })
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.getByText('2 arquivos, 3 peças numa mesa')).toBeInTheDocument()
  expect(screen.getByText('Ver peças (3)')).toBeInTheDocument()
  expect(screen.getByText('a ×1')).toBeInTheDocument()
  expect(screen.getByText('b ×2')).toBeInTheDocument()
  expect(screen.queryByText(/fatie o conjunto no fatiador/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Fatiar no agente' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (3 peças)' })).toBeEnabled()
})

test('Fatiar a mesa manda todas as peças com as cópias e o resultado tira o selo', async () => {
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')], { 'b.stl': 2 })
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (3 peças)' }))
  expect(h.createSliceSetJob).toHaveBeenCalledOnce()
  const parts = h.createSliceSetJob.mock.calls[0][0] as { file: File; copies: number }[]
  expect(parts.map((p) => [p.file.name, p.copies])).toEqual([['a.stl', 1], ['b.stl', 2]])
  expect(h.createSliceJob).not.toHaveBeenCalled()
  await screen.findByText('Na fila (aguardando agente)')
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus()
  act(() => h.emit?.(job({ status: 'running', agentId: 'a2', claimedAt: new Date().toISOString() })))
  expect(await screen.findByText(/Fatiando 3 peças no PC-Nova… 0:0\d/)).toBeInTheDocument()
  act(() => h.emit?.(mesaDone))
  expect(await screen.findByDisplayValue('5h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('100')
  expect(screen.queryByText('estimado')).toBeNull()
  expect(screen.getByText('Peso e tempo da mesa com 3 peças, pelo fatiamento.')).toHaveFocus()
})

test('conjunto com linha já fatiada: o resultado soma o exato da linha com a mesa', async () => {
  await importKit([agentMulti], [gcodeFile('pronto.gcode'), tetraFile('a.stl'), tetraFile('b.stl')])
  expect(screen.getByText('2 arquivos, 2 peças numa mesa')).toBeInTheDocument()
  expect(screen.queryByText('pronto ×1')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' }))
  expect((h.createSliceSetJob.mock.calls[0][0] as { file: File }[]).map((p) => p.file.name)).toEqual(['a.stl', 'b.stl'])
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(mesaDone))
  expect(await screen.findByDisplayValue('7h00')).toBeInTheDocument() // 2h do G-code + 5h da mesa
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('150') // 50 + 100
  expect(screen.queryByText('estimado')).toBeNull()
})

test('conjunto só de arquivos fatiados não tem botão de fatiar', async () => {
  await importKit([agentMulti], [gcodeFile('a.gcode'), gcodeFile('b.gcode')])
  expect(screen.queryByText('estimado')).toBeNull()
  expect(screen.queryByRole('button', { name: /Fatiar/ })).toBeNull()
})

test('agente só com slice:<k> pede atualização e bloqueia a mesa', async () => {
  await importKit([agent], [tetraFile('a.stl'), tetraFile('b.stl')])
  expect(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' })).toBeDisabled()
  expect(screen.getByText('Atualize o agente para fatiar a mesa.')).toBeInTheDocument()
})

test('sem nenhum agente a mesa usa o motivo de sempre', async () => {
  await importKit([], [tetraFile('a.stl'), tetraFile('b.stl')])
  expect(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' })).toBeDisabled()
  expect(screen.getByText(/Nenhum agente com Orca-Flashforge visto nas últimas 24 h/)).toBeInTheDocument()
})

test('nao-cabe: avisa com a mensagem própria e Separar em itens gera itens fatiáveis', async () => {
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')], { 'b.stl': 2 })
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (3 peças)' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(job({ status: 'failed', error: 'nao-cabe: As peças não cabem numa mesa da impressora.' })))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/^As 3 peças não cabem numa mesa da .+\. Separe em itens ou escolha outra impressora\.$/)
  expect(screen.getByRole('button', { name: /^Tentar de novo/ })).toHaveFocus()
  expect(screen.getByText('estimado')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Separar em itens' }))
  expect(screen.getByRole('heading', { level: 3, name: 'a' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'b' })).toBeInTheDocument()
  expect(screen.queryByRole('heading', { level: 3, name: 'Kit' })).toBeNull()
  expect(screen.queryByText(/numa mesa/)).toBeNull()
  const buttons = screen.getAllByRole('button', { name: 'Fatiar no agente' })
  expect(buttons).toHaveLength(2)
  await userEvent.click(buttons[1])
  expect(h.createSliceJob).toHaveBeenCalledOnce()
  expect(h.createSliceJob.mock.calls[0][0].name).toBe('b.stl')
})

test('outro erro na mesa continua como O fatiamento falhou', async () => {
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')])
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(job({ status: 'failed', error: 'Orca fechou' })))
  expect(await screen.findByRole('alert')).toHaveTextContent('O fatiamento falhou: Orca fechou.')
  expect(screen.queryByRole('button', { name: 'Separar em itens' })).toBeNull()
})

test('depois de 60 s na fila aparece o aviso âmbar', async () => {
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')])
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' }))
    await screen.findByText('Na fila (aguardando agente)')
    expect(screen.queryByText(/Nenhum agente pegou o trabalho ainda/)).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
    expect(screen.getByText('Nenhum agente pegou o trabalho ainda. Confira se o agente está ligado.')).toBeInTheDocument()
  } finally {
    vi.useRealTimers()
  }
})

test('trocar a impressora do item descarta o fatiamento da mesa em curso', async () => {
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')])
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' }))
  await screen.findByText('Na fila (aguardando agente)')
  const select = screen.getByLabelText('Impressora') as HTMLSelectElement
  const other = TEST_PRINTERS.find((p) => p.id !== select.value)!
  await userEvent.selectOptions(select, other.id)
  expect(h.cancelJob).toHaveBeenCalledWith('j1')
  expect(screen.queryByText('Na fila (aguardando agente)')).toBeNull()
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

test('Separar em itens recalcula o tempo estimado pela impressora do conjunto, não pela primeira', async () => {
  const slow = { ...withPresets[0], gramsPerHour: 10 }
  const fast = { ...withPresets[1], gramsPerHour: 30 }
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')], {}, { ...ctx, printers: [slow, fast] })
  await userEvent.selectOptions(screen.getByLabelText('Impressora'), fast.id)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(job({ status: 'failed', error: 'nao-cabe: As peças não cabem numa mesa da impressora.' })))
  await userEvent.click(await screen.findByRole('button', { name: 'Separar em itens' }))
  const hours = screen.getAllByLabelText(/^Tempo de impressão/)
  expect(hours).toHaveLength(2)
  hours.forEach((el) => expect(el).toHaveValue('2h46')) // 83 g / 30 g/h
})

// --- Aviso de perfis (AG2) ---
const bareCtx: QuoteContext = { ...ctx, printers: TEST_PRINTERS }
const AD5X = TEST_PRINTERS[0]

test('impressora sem perfis: Fatiar no agente fica desabilitado com o motivo e o link para a Config', async () => {
  render(<QuickQuoteEditor ctx={bareCtx} agents={[agent]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  const button = screen.getByRole('button', { name: 'Fatiar no agente' })
  expect(button).toBeDisabled()
  expect(screen.getByText(`A ${AD5X.name} está sem perfis de fatiamento`)).toBeInTheDocument()
  const link = screen.getByRole('link', { name: `Escolher perfis da ${AD5X.name} em Config (abre em nova aba)` })
  expect(link).toHaveAttribute('href', `#/config?impressora=${AD5X.id}`)
  expect(link).toHaveAttribute('target', '_blank')
  await userEvent.click(button)
  expect(h.createSliceJob).not.toHaveBeenCalled()
})

test('na janela de importar: texto exato com um ponto só e o link no fim', async () => {
  render(<QuickQuoteEditor ctx={bareCtx} agents={[agent]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  const p = screen.getByText(`Fatiar no agente indisponível: a ${AD5X.name} está sem perfis de fatiamento.`, { exact: false })
  expect(p.textContent).toMatch(/^Fatiar no agente indisponível: a .+ está sem perfis de fatiamento\. Escolher em Config/)
  expect(p.textContent).not.toContain('..')
  expect(screen.getByRole('link', { name: /Escolher perfis da/ })).toHaveAttribute('href', `#/config?impressora=${AD5X.id}`)
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toBeDisabled()
})

test('Fatiar a mesa sem perfis fica desabilitado e não cria trabalho', async () => {
  await importKit([agentMulti], [tetraFile('a.stl'), tetraFile('b.stl')], {}, bareCtx)
  const button = screen.getByRole('button', { name: 'Fatiar a mesa de Kit (2 peças)' })
  expect(button).toBeDisabled()
  expect(screen.getByText(`A ${AD5X.name} está sem perfis de fatiamento`)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Escolher perfis da/ })).toHaveAttribute('target', '_blank')
  await userEvent.click(button)
  expect(h.createSliceSetJob).not.toHaveBeenCalled()
})

test('offline e sem perfis: vale a mensagem de perfis', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    render(<QuickQuoteEditor ctx={bareCtx} agents={[agent]} />)
    await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
    await screen.findByText('estimado')
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
    expect(screen.getByText(`A ${AD5X.name} está sem perfis de fatiamento`)).toBeInTheDocument()
    expect(screen.queryByText('Fatiar precisa de internet')).toBeNull()
  } finally {
    vi.restoreAllMocks()
  }
})

test('offline com perfis: Fatiar precisa de internet, sem link', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    render(<QuickQuoteEditor ctx={ctx} agents={[agent]} />)
    await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
    await screen.findByText('estimado')
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
    expect(screen.getByText('Fatiar precisa de internet')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Config/ })).toBeNull()
  } finally {
    vi.restoreAllMocks()
  }
})

test('agente antigo (sem lista de perfis) com perfis escolhidos fatia normal', async () => {
  await importTetra()
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(h.createSliceJob).toHaveBeenCalledOnce()
})

test('perfil que nenhum agente publicou bloqueia com link Trocar em Config', async () => {
  const published: Agent = { ...agent, presets: { 'orca-flashforge': { machine: ['Outro'], process: ['P'] } } }
  render(<QuickQuoteEditor ctx={ctx} agents={[published]} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toBeDisabled()
  expect(screen.getByText('O perfil “M” não está em nenhum agente')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /^Trocar perfis da/ })).toHaveAttribute('href', `#/config?impressora=${AD5X.id}`)
})

// --- Importar usa a impressora do item de origem (AG3) ---
const [P1, P2] = TEST_PRINTERS
const bare = (p: (typeof TEST_PRINTERS)[number]) => ({ ...p, slicePresets: undefined })
const full = (p: (typeof TEST_PRINTERS)[number]) => ({ ...p, slicePresets: PRESETS })

async function pickPrinter(id: string) {
  await userEvent.selectOptions(screen.getByLabelText('Impressora'), id)
}

test('origem na 2ª impressora com perfis (1ª sem): sem aviso, Fatiar usa a 2ª e o item nasce nela', async () => {
  const c = { ...ctx, printers: [bare(P1), { ...P2, slicePresets: { machine: 'M2', process: 'P2' } }] }
  render(<QuickQuoteEditor ctx={c} agents={[agent]} />)
  await pickPrinter(P2.id)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  expect(screen.queryByText(/sem perfis de fatiamento/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(h.createSliceJob).toHaveBeenCalledOnce()
  expect(h.createSliceJob.mock.calls[0][1]).toMatchObject({ machine: 'M2', process: 'P2' })
  await screen.findByText('Na fila (aguardando agente)')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByLabelText('Impressora')).toHaveValue(P2.id)
})

test('origem na 2ª impressora sem perfis (1ª com): o aviso e o link são da 2ª', async () => {
  const c = { ...ctx, printers: [full(P1), bare(P2)] }
  render(<QuickQuoteEditor ctx={c} agents={[agent]} />)
  await pickPrinter(P2.id)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), tetraFile())
  await screen.findByText('estimado')
  expect(screen.getByText(`Fatiar no agente indisponível: a ${P2.name} está sem perfis de fatiamento.`, { exact: false })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /Escolher perfis da/ })).toHaveAttribute('href', `#/config?impressora=${P2.id}`)
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toBeDisabled()
})

test('item de origem com impressora removida do contexto cai na 1ª', async () => {
  const c = { ...ctx, printers: [full(P1), bare(P2)] }
  const quote = estimatedQuote('draft')
  quote.items![0].printerId = 'sumiu'
  render(<QuickQuoteEditor ctx={c} agents={[agent]} initial={quote} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), [tetraFile('a.stl'), tetraFile('b.stl')])
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  expect(screen.queryByText(/sem perfis de fatiamento/)).toBeNull()
})

test('modo multi com vários arquivos a partir do 2º item: usa a impressora do 2º item', async () => {
  const c = { ...ctx, printers: [full(P1), bare(P2)] }
  render(<QuickQuoteEditor ctx={c} agents={[agent]} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  const selects = screen.getAllByLabelText('Impressora')
  await userEvent.selectOptions(selects[1], P2.id)
  await userEvent.upload(screen.getAllByLabelText(/^Arquivos de/)[1], [tetraFile('a.stl'), tetraFile('b.stl')])
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  expect(screen.getByText(`Fatiar no agente indisponível: a ${P2.name} está sem perfis de fatiamento.`, { exact: false })).toBeInTheDocument()
})
