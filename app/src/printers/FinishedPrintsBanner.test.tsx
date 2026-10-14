import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { ensureSeeds, SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, Part, PrintHistory, PrinterProfile } from '../domain/types'
import { newProject } from '../project/record'
import { spoolRemaining } from '../stock/stock'
import { createSpools } from '../stock/stockService'

const m = vi.hoisted(() => ({ pending: [] as unknown[], agents: [] as unknown[], markDeducted: vi.fn(), notify: vi.fn() }))
vi.mock('./usePendingDeductions', () => ({ usePendingDeductions: () => m.pending, notifyPendingChanged: m.notify }))
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: m.agents, loading: false, error: null, online: true, refresh: vi.fn() }) }))
vi.mock('./printersClient', async (orig) => ({ ...(await orig<typeof import('./printersClient')>()), markDeducted: m.markDeducted }))

import { FinishedPrintsBanner } from './FinishedPrintsBanner'

const fil = SEED_FILAMENTS[0].id
const hist = (patch: Partial<PrintHistory> = {}): PrintHistory => ({
  id: 'h1', printerId: 'p1', fileName: 'peça.gcode', startedAt: '', finishedAt: '', result: 'completed',
  grams: [{ tool: 0, grams: 42 }], projectId: null, partId: null, deducted: false, ...patch,
})
const part: Part = { id: 'pt1', name: 'Vaso', printerId: '', printHours: 1, quantity: 1, reprints: 0, materials: [{ filamentId: fil, grams: 40 }], status: 'printing', fileIds: [] }
const remaining = async (spoolId: string) => spoolRemaining((await repo.spoolEvents.list()).filter((e) => e.spoolId === spoolId))

beforeEach(async () => {
  await db.delete()
  await db.open()
  await ensureSeeds(db)
  await db.printers.clear()
  await repo.printers.save({ id: 'p1', name: 'Neptune', powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false } as unknown as PrinterProfile)
  m.agents = [{ id: 'a1', locationId: 'seed-location-casa-b', printers: [{ printerId: 'p1', driver: 'moonraker', capabilities: [], cameraStreamUrl: null }] } as unknown as Agent]
  m.pending = [hist()]
  m.markDeducted.mockReset().mockResolvedValue(undefined)
  m.notify.mockReset()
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
  const p = newProject({ printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS })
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
