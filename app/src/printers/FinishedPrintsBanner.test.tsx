import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, Part, PrintHistory, PrinterProfile } from '../domain/types'
import { newProject } from '../project/record'
import { spoolRemaining } from '../stock/stock'
import { createSpools, partDeductions } from '../stock/stockService'
import { pricePerKgCents } from '../domain/money'
import { partWasteCents } from '../project/record'

const m = vi.hoisted(() => ({ pending: [] as unknown[], agents: [] as unknown[], markDeducted: vi.fn(), notify: vi.fn(), sliced: vi.fn() }))
vi.mock('./usePendingDeductions', () => ({ usePendingDeductions: () => m.pending, notifyPendingChanged: m.notify }))
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: m.agents, loading: false, error: null, online: true, refresh: vi.fn() }) }))
vi.mock('./printersClient', async (orig) => ({ ...(await orig<typeof import('./printersClient')>()), markDeducted: m.markDeducted }))

vi.mock('../sliced/slicedClient', async (orig) => ({ ...(await orig<typeof import('../sliced/slicedClient')>()), listSlicedFiles: m.sliced }))
import { marcar } from './loads'
import { setSpoolStatus } from '../stock/stockService'
import { FinishedPrintsBanner } from './FinishedPrintsBanner'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

const fil = SEED_FILAMENTS[0].id
const hist = (patch: Partial<PrintHistory> = {}): PrintHistory => ({
  id: 'h1', printerId: 'p1', fileName: 'peça.gcode', startedAt: '', finishedAt: '', result: 'completed',
  grams: [{ tool: 0, grams: 42 }], projectId: null, partId: null, deducted: false, progress: null, externalId: null, ...patch,
})
const part: Part = { id: 'pt1', name: 'Vaso', printerId: '', printHours: 1, quantity: 1, reprints: 0, materials: [{ filamentId: fil, grams: 40 }], status: 'printing', fileIds: [] }
const remaining = async (spoolId: string) => spoolRemaining((await repo.spoolEvents.list()).filter((e) => e.spoolId === spoolId))

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  await db.printers.clear()
  await repo.printers.save({ id: 'p1', name: 'Neptune', powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false } as unknown as PrinterProfile)
  m.agents = [{ id: 'a1', locationId: 'seed-location-casa-b', printers: [{ printerId: 'p1', driver: 'moonraker', capabilities: [], cameraStreamUrl: null }] } as unknown as Agent]
  m.pending = [hist()]
  m.markDeducted.mockReset().mockResolvedValue(undefined)
  m.notify.mockReset()
  m.sliced.mockReset().mockResolvedValue([])
})

test('sem pendências não renderiza nada', () => {
  m.pending = []
  const { container } = render(<FinishedPrintsBanner />)
  expect(container).toBeEmptyDOMElement()
})

test('mostra o aviso com as gramas e Pular grava deducted sem consumo', async () => {
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText('Neptune terminou peça.gcode — descontar 42 g do estoque?')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Pular' }))
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect(m.notify).toHaveBeenCalled()
  expect(await repo.spoolEvents.list()).toHaveLength(0)
})

test('sem peça: escolhe o filamento, sugere o rolo do local da impressora e desconta', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const [b] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 500, tareG: 200 })
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  const form = await screen.findByRole('form', { name: 'Descontar do estoque' })
  expect(form).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas')).toHaveValue('42')
  await userEvent.selectOptions(screen.getByLabelText('Filamento'), fil)
  await waitFor(() => expect(screen.getByLabelText('Rolo')).toHaveValue(b.id))
  await userEvent.click(screen.getAllByRole('button', { name: 'Descontar' }).at(-1)!)
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect(await remaining(b.id)).toBe(458)
  expect(await remaining(a.id)).toBe(1000)
  expect((await repo.spoolEvents.list()).find((e) => e.kind === 'consume')!.id).toBe('consume:history:h1:0')
})

test('sem gramas no histórico: campo manual', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  m.pending = [hist({ grams: null })]
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText('Neptune terminou peça.gcode — descontar do estoque?')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  await userEvent.selectOptions(await screen.findByLabelText('Filamento'), fil)
  await userEvent.type(screen.getByLabelText('Gramas'), '12,5')
  await userEvent.click(screen.getAllByRole('button', { name: 'Descontar' }).at(-1)!)
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalled())
  expect(await remaining(a.id)).toBe(987.5)
})

test('Voltar fecha o formulário sem gravar deducted', async () => {
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Voltar' }))
  expect(m.markDeducted).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Pular' })).toBeInTheDocument()
})

async function seedPartProject(status: Part['status'] = 'printing') {
  const p = newProject({ printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS })
  await repo.projects.save({ ...p, id: 'pr1', status: 'printing', parts: [{ ...part, status }] })
}

test('com peça: só vira Impressa depois do desconto gravado (ids determinísticos)', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  m.pending = [hist({ projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  const dialog = await screen.findByRole('form', { name: 'Descontar do estoque' })
  expect(dialog).toHaveTextContent('Vaso')
  expect((await repo.projects.get('pr1'))!.parts[0].status).toBe('printing') // abrir o diálogo não muda a peça
  await userEvent.click(screen.getAllByRole('button', { name: 'Descontar' }).at(-1)!)
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect(await remaining(a.id)).toBe(960)
  expect((await repo.projects.get('pr1'))!.parts[0].status).toBe('printed')
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume').map((e) => e.id)).toEqual(['consume:pr1:pt1:0'])
})

test('com peça: Pular dentro do diálogo não muda a peça nem consome', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  m.pending = [hist({ projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  const form = screen.getByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(within(form).getByRole('button', { name: 'Pular' }))
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect((await repo.projects.get('pr1'))!.parts[0].status).toBe('printing')
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')).toHaveLength(0)
})

test('com peça: Pular no aviso também não muda a peça', async () => {
  await seedPartProject()
  m.pending = [hist({ projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Pular' }))
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect((await repo.projects.get('pr1'))!.parts[0].status).toBe('printing')
})

async function seedDeducted() {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await seedPartProject('printed')
  const { deductForPart } = await import('../stock/stockService')
  await deductForPart('pr1', 'pt1', [{ filamentId: fil, grams: 40, spoolId: a.id, index: 0 }])
  m.pending = [hist({ projectId: 'pr1', partId: 'pt1' })]
  return a
}

test('peça já descontada: pergunta sobre reimpressão; Não marca sem duplicar', async () => {
  const a = await seedDeducted()
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  expect(await screen.findByText('Esta peça já teve desconto. Descontar de novo (reimpressão)?')).toBeInTheDocument()
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Não' }))
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect(await remaining(a.id)).toBe(960)
})

test('peça já descontada: Sim desconta de novo com ids consume:history:<id>:<índice>', async () => {
  const a = await seedDeducted()
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Sim, descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(screen.getAllByRole('button', { name: 'Descontar' }).at(-1)!)
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect(await remaining(a.id)).toBe(920)
  expect((await repo.spoolEvents.list()).filter((e) => e.kind === 'consume').map((e) => e.id).sort()).toEqual(['consume:history:h1:0', 'consume:pr1:pt1:0'])
})

// ---------- FT3 / FT-B: canceladas e interrompidas ----------
const cancelled = (patch: Partial<PrintHistory> = {}) => hist({ result: 'cancelled', progress: 0.43, grams: [{ tool: 0, grams: 52 }], ...patch })
const submitBtn = () => screen.getAllByRole('button', { name: 'Descontar' }).at(-1)!
const consumes = async () => (await repo.spoolEvents.list()).filter((e) => e.kind === 'consume')

test('rótulo da seção', () => {
  render(<FinishedPrintsBanner />)
  expect(screen.getByRole('region', { name: 'Impressões para baixa no estoque' })).toBeInTheDocument()
})

test('cancelada: chip e texto exato, botão alto', async () => {
  m.pending = [cancelled()]
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText('Neptune: peça.gcode cancelada em 43% — descontar ~52 g do estoque (estimativa)?')).toBeInTheDocument()
  expect(screen.getByText('Cancelada')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Descontar' })).toHaveClass('min-h-11')
})

test('concluída: sem chip', async () => {
  render(<FinishedPrintsBanner />)
  await screen.findByText('Neptune terminou peça.gcode — descontar 42 g do estoque?')
  expect(screen.queryByText('Cancelada')).not.toBeInTheDocument()
  expect(screen.queryByText('Interrompida')).not.toBeInTheDocument()
})

test('interrompida: chip e texto com queda ou erro', async () => {
  m.pending = [cancelled({ result: 'error' })]
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText('Neptune: peça.gcode interrompida em 43% (queda ou erro) — descontar ~52 g do estoque (estimativa)?')).toBeInTheDocument()
  expect(screen.getByText('Interrompida')).toBeInTheDocument()
})

test('percentual: 0.999 vira 99% e 0.004 vira no início', async () => {
  m.pending = [cancelled({ progress: 0.999 })]
  const { unmount } = render(<FinishedPrintsBanner />)
  expect(await screen.findByText(/cancelada em 99%/)).toBeInTheDocument()
  unmount()
  m.pending = [cancelled({ progress: 0.004 })]
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText(/cancelada no início/)).toBeInTheDocument()
})

test('sem gramas: sem "~ g", campo vazio e nota de sem estimativa', async () => {
  m.pending = [cancelled({ grams: null })]
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText('Neptune: peça.gcode cancelada em 43% — descontar do estoque?')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  expect(await screen.findByLabelText('Gramas')).toHaveValue('')
  expect(screen.getByText('Sem estimativa: informe as gramas gastas.')).toBeInTheDocument()
})

test('gramas pré-preenchidas e editáveis; nota fixa por aria-describedby; nada grava antes do Descontar', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  m.pending = [cancelled({ grams: [{ tool: 0, grams: 30 }] })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  const form = await screen.findByRole('form', { name: 'Descontar do estoque' })
  expect(form).toHaveTextContent('Cancelada em 43%. As gramas são uma estimativa pelo progresso.')
  const grams = screen.getByLabelText('Gramas')
  expect(grams).toHaveValue('30')
  const note = 'Estimativa: ~30 g pelo progresso de 43%. Corrija se souber o valor.'
  expect(grams).toHaveAccessibleDescription(note)
  await userEvent.clear(grams)
  await userEvent.type(grams, '25')
  expect(grams).toHaveAccessibleDescription(note)
  await userEvent.selectOptions(screen.getByLabelText('Filamento'), fil)
  expect(m.markDeducted).not.toHaveBeenCalled()
  expect(await consumes()).toHaveLength(0)
  await userEvent.click(submitBtn())
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect(await remaining(a.id)).toBe(975)
  const evs = await consumes()
  expect(evs.map((e) => e.id)).toEqual(['consume:history:h1:0'])
  expect(evs[0].note).toBe('Impressão cancelada (43%): peça.gcode')
})

test('Voltar não grava nada e devolve o foco ao Descontar do card', async () => {
  m.pending = [cancelled()]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Voltar' }))
  expect(m.markDeducted).not.toHaveBeenCalled()
  expect(await consumes()).toHaveLength(0)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Descontar' })).toHaveFocus())
})

test('repetir a baixa da mesma impressão não duplica', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  m.pending = [cancelled()]
  for (let k = 0; k < 2; k++) {
    const { unmount } = render(<FinishedPrintsBanner />)
    await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
    await userEvent.selectOptions(await screen.findByLabelText('Filamento'), fil)
    await userEvent.click(submitBtn())
    await waitFor(() => expect(m.markDeducted).toHaveBeenCalledTimes(k + 1))
    unmount()
  }
  expect(await consumes()).toHaveLength(1)
  expect(await remaining(a.id)).toBe(948)
})

test('cancelada de peça: formulário (sem reimpressão), filamento da peça, peça não vira impressa, sem projectId/partId', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  m.pending = [cancelled({ projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  const form = await screen.findByRole('form', { name: 'Descontar do estoque' })
  expect(form).toHaveTextContent('Cancelada em 43% · Peça Vaso, que continua como está (não vira impressa).')
  expect(screen.queryByText(/reimpressão/)).not.toBeInTheDocument()
  expect(screen.getByLabelText('Filamento')).toHaveValue(fil)
  await userEvent.click(submitBtn())
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect((await repo.projects.get('pr1'))!.parts[0].status).toBe('printing')
  const [ev] = await consumes()
  expect(ev).toMatchObject({ projectId: null, partId: null, note: 'Impressão cancelada (43%): Vaso — peça.gcode' })
  expect(await remaining(a.id)).toBe(948)
})

test('depois da cancelada de peça, a concluída da mesma peça não vê "já teve desconto"', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  m.pending = [cancelled({ projectId: 'pr1', partId: 'pt1' })]
  const { unmount } = render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(submitBtn())
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalled())
  unmount()
  m.pending = [hist({ id: 'h2', projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  expect(screen.queryByText('Esta peça já teve desconto. Descontar de novo (reimpressão)?')).not.toBeInTheDocument()
})

test('validação: sem filamento e gramas zeradas bloqueiam e não chamam markDeducted', async () => {
  m.pending = [cancelled({ grams: null })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(submitBtn())
  expect(screen.getByLabelText('Filamento')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByText('Escolha o filamento.')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByText('Informe as gramas (maior que 0).')).toBeInTheDocument()
  expect(screen.getByLabelText('Filamento')).toHaveFocus()
  expect(m.markDeducted).not.toHaveBeenCalled()
  expect(await consumes()).toHaveLength(0)
})

test('concluída sem peça: antes marcava descontado sem tirar nada do estoque; agora bloqueia', async () => {
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(submitBtn()) // filamento não escolhido
  expect(screen.getByText('Escolha o filamento.')).toBeInTheDocument()
  expect(m.markDeducted).not.toHaveBeenCalled()
  expect(await consumes()).toHaveLength(0)
})

test('duas ferramentas: fieldsets com legenda, estimativas por ferramenta e soma no aviso', async () => {
  m.pending = [cancelled({ grams: [{ tool: 0, grams: 30 }, { tool: 1, grams: 22 }] })]
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText(/descontar ~52 g do estoque/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Descontar' }))
  const form = await screen.findByRole('form', { name: 'Descontar do estoque' })
  expect(within(form).getAllByRole('group').map((g) => g.querySelector('legend')?.textContent)).toEqual(['Ferramenta 1', 'Ferramenta 2'])
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('30')
  expect(screen.getByLabelText('Gramas 2')).toHaveValue('22')
})

test('enviando: Descontando…, desabilitados e aria-busy', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  let release: () => void = () => {}
  m.markDeducted.mockReturnValue(new Promise<void>((r) => { release = r }))
  m.pending = [cancelled()]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await userEvent.selectOptions(await screen.findByLabelText('Filamento'), fil)
  await userEvent.click(submitBtn())
  const form = await screen.findByRole('form', { name: 'Descontar do estoque' })
  await waitFor(() => expect(form).toHaveAttribute('aria-busy', 'true'))
  expect(screen.getByRole('button', { name: 'Descontando…' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Voltar' })).toBeDisabled()
  release()
})

test('erro ao gravar: alert, valores mantidos e nova tentativa sem duplicar', async () => {
  const [a] = await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  m.markDeducted.mockRejectedValueOnce(new Error('sem rede'))
  m.pending = [cancelled()]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await userEvent.selectOptions(await screen.findByLabelText('Filamento'), fil)
  await userEvent.clear(screen.getByLabelText('Gramas'))
  await userEvent.type(screen.getByLabelText('Gramas'), '20')
  await userEvent.click(submitBtn())
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível descontar: sem rede. Tente de novo.')
  expect(screen.getByLabelText('Gramas')).toHaveValue('20')
  expect(screen.getByLabelText('Filamento')).toHaveValue(fil)
  await userEvent.click(submitBtn())
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledTimes(2))
  expect(await consumes()).toHaveLength(1)
  expect(await remaining(a.id)).toBe(980)
})

test('nome de arquivo longo quebra em qualquer ponto', async () => {
  m.pending = [cancelled({ fileName: 'Suporte_headset_v3_0.2mm_PLA_NEPTUNE4MAX_3h12m.gcode' })]
  render(<FinishedPrintsBanner />)
  expect(await screen.findByText(/Suporte_headset_v3/)).toHaveClass('[overflow-wrap:anywhere]')
})

// --- FT8: rolo carregado e palpite do fatiado ---
const PETG = 'f-petg'
const saveFilament = () =>
  repo.filaments.save({ id: PETG, brand: 'Voolt', type: 'PETG', colorName: 'Azul', colorHex: '#0000ff', pricePaidCents: 10000, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false })
const slicedFile = (patch: Record<string, unknown> = {}) => ({
  id: 's1', fileName: 'peça.gcode', projectName: null, createdAt: '2026-01-01T00:00:00Z',
  materials: [{ tool: 0, grams: 40, type: 'PETG', colorHex: '#0000ff' }], ...patch,
})
const openForm = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
}

test('rolo carregado no bico: filamento e rolo vêm preenchidos, nota de origem, e a baixa usa esse rolo', async () => {
  await saveFilament()
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 300, tareG: 200 })
  const [loaded] = await createSpools({ filamentId: PETG, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await marcar('p1', 0, loaded.id)
  render(<FinishedPrintsBanner />)
  await openForm()
  await waitFor(() => expect(screen.getByLabelText('Filamento')).toHaveValue(PETG))
  expect(screen.getByLabelText('Rolo')).toHaveValue(loaded.id)
  expect(screen.getByText('Rolo carregado no Bico')).toBeInTheDocument()
  expect(m.markDeducted).not.toHaveBeenCalled()
  await userEvent.click(submitBtn())
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  expect(await remaining(loaded.id)).toBe(958)
  expect((await repo.spoolEvents.list()).find((e) => e.kind === 'consume')!.id).toBe('consume:history:h1:0')
})

test('rolo carregado continua editável', async () => {
  await saveFilament()
  const [loaded] = await createSpools({ filamentId: PETG, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  const [other] = await createSpools({ filamentId: PETG, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await marcar('p1', 0, loaded.id)
  render(<FinishedPrintsBanner />)
  await openForm()
  await waitFor(() => expect(screen.getByLabelText('Rolo')).toHaveValue(loaded.id))
  await userEvent.selectOptions(screen.getByLabelText('Rolo'), other.id)
  expect(screen.getByLabelText('Rolo')).toHaveValue(other.id)
  expect(screen.queryByText('Rolo carregado no Bico')).not.toBeInTheDocument()
})

test('carregado ganha da peça do orçamento e do palpite do fatiado', async () => {
  await saveFilament()
  const [loaded] = await createSpools({ filamentId: PETG, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  await marcar('p1', 0, loaded.id)
  m.sliced.mockResolvedValue([slicedFile({ materials: [{ tool: 0, grams: 1, type: 'PLA', colorHex: '#000000' }] })])
  m.pending = [cancelled({ projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await openForm()
  await waitFor(() => expect(screen.getByLabelText('Filamento')).toHaveValue(PETG))
  expect(screen.getByLabelText('Rolo')).toHaveValue(loaded.id)
})

test('peça do orçamento ganha do palpite do fatiado', async () => {
  await saveFilament()
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  m.sliced.mockResolvedValue([slicedFile()]) // palpite diria PETG azul
  m.pending = [cancelled({ projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await openForm()
  expect(screen.getByLabelText('Filamento')).toHaveValue(fil)
  await new Promise((r) => setTimeout(r, 50))
  expect(screen.getByLabelText('Filamento')).toHaveValue(fil)
  expect(screen.queryByText('Palpite pelo arquivo fatiado')).not.toBeInTheDocument()
})

test('palpite pelo arquivo fatiado: preenche só quando o filamento é igual e avisa a origem', async () => {
  await saveFilament()
  const [petg] = await createSpools({ filamentId: PETG, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  m.sliced.mockResolvedValue([slicedFile({ fileName: 'PEÇA.gcode.3mf' })])
  render(<FinishedPrintsBanner />)
  await openForm()
  await waitFor(() => expect(screen.getByLabelText('Filamento')).toHaveValue(PETG))
  expect(screen.getByText('Palpite pelo arquivo fatiado')).toBeInTheDocument()
  expect(screen.getByLabelText('Rolo')).toHaveValue(petg.id)
  expect(m.markDeducted).not.toHaveBeenCalled()
})

test('palpite: material sem filamento igual, outro arquivo ou falha da nuvem deixam vazio sem erro', async () => {
  await saveFilament()
  m.sliced.mockResolvedValue([slicedFile({ materials: [{ tool: 0, grams: 1, type: 'ABS', colorHex: '#ffffff' }] }), slicedFile({ id: 's2', fileName: 'outra.gcode' })])
  const { unmount } = render(<FinishedPrintsBanner />)
  await openForm()
  await waitFor(() => expect(m.sliced).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 30))
  expect(screen.getByLabelText('Filamento')).toHaveValue('')
  unmount()
  m.sliced.mockReset().mockRejectedValue(new Error('offline'))
  render(<FinishedPrintsBanner />)
  await openForm()
  await waitFor(() => expect(m.sliced).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 30))
  expect(screen.getByLabelText('Filamento')).toHaveValue('')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('rolo carregado arquivado é ignorado', async () => {
  await saveFilament()
  const [loaded] = await createSpools({ filamentId: PETG, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await marcar('p1', 0, loaded.id)
  await setSpoolStatus(loaded.id, 'archived')
  render(<FinishedPrintsBanner />)
  await openForm()
  await new Promise((r) => setTimeout(r, 30))
  expect(screen.getByLabelText('Filamento')).toHaveValue('')
})

test('FT10: a cancelada de peça vira desperdício da peça (gramas e custo) e não conta como baixa', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  m.pending = [cancelled({ projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(submitBtn())
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h1'))
  const p = (await repo.projects.get('pr1'))!.parts[0]
  const f = SEED_FILAMENTS[0]
  expect(p.waste).toEqual([{ historyId: 'h1', grams: 52, cents: Math.round((52 / 1000) * pricePerKgCents(f.pricePaidCents, f.spoolWeightG)) }])
  expect(partWasteCents(p)).toBe(p.waste![0].cents)
  expect(await partDeductions('pr1', 'pt1')).toHaveLength(0)
})

test('FT10: reimpressão da peça cancelada pede a baixa normal; a perda fica e não há aviso falso', async () => {
  await createSpools({ filamentId: fil, locationId: 'seed-location-casa-b', initialNetG: 1000, tareG: 200 })
  await seedPartProject()
  m.pending = [cancelled({ projectId: 'pr1', partId: 'pt1' })]
  const { unmount } = render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await screen.findByRole('form', { name: 'Descontar do estoque' })
  await userEvent.click(submitBtn())
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalled())
  unmount()
  m.pending = [hist({ id: 'h2', projectId: 'pr1', partId: 'pt1' })]
  render(<FinishedPrintsBanner />)
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  expect(screen.queryByText(/já teve desconto/)).not.toBeInTheDocument()
  await userEvent.click(await screen.findByRole('button', { name: 'Descontar' }))
  await waitFor(() => expect(m.markDeducted).toHaveBeenCalledWith('h2'))
  const p = (await repo.projects.get('pr1'))!.parts[0]
  expect(p.status).toBe('printed')
  expect(p.waste).toHaveLength(1)
  expect(await partDeductions('pr1', 'pt1')).toHaveLength(1)
})
