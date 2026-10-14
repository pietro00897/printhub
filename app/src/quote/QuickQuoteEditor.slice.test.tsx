import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { strToU8, zipSync } from 'fflate'
import { beforeEach, expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, Job } from '../domain/types'
import type { QuoteContext } from './form'

const h = vi.hoisted(() => ({
  emit: null as ((job: unknown) => void) | null,
  createSliceJob: vi.fn(),
  getJob: vi.fn(),
}))
vi.mock('../agents/jobsClient', () => ({
  createSliceJob: h.createSliceJob,
  cancelJob: vi.fn(),
  downloadUrl: vi.fn(),
  getJob: (id: string) => h.getJob(id),
  watchJob: vi.fn((_id: string, cb: (job: unknown) => void) => { h.emit = cb; return () => {} }),
}))
const agent: Agent = {
  id: 'a1', name: 'PC', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca', 'slice:orca-flashforge'],
  presets: {}, paused: false, lastSeen: new Date().toISOString(), createdAt: '',
}
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [agent], loading: false, error: null, online: true, refresh: async () => {} }) }))

import { QuickQuoteEditor } from './QuickQuoteEditor'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const job = (patch: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'slice', status: 'queued', requires: 'slice:orca-flashforge', payload: { slicer: 'orca-flashforge', inputPath: 'p', fileName: 'a.stl', machine: '', process: '', filaments: [], plate: 0 },
  result: null, error: null, agentId: 'a1', attempts: 0, createdAt: new Date().toISOString(), claimedAt: null, heartbeatAt: null, finishedAt: null, ...patch,
})

beforeEach(() => {
  vi.clearAllMocks()
  h.createSliceJob.mockResolvedValue(job())
  h.getJob.mockResolvedValue(job())
})

test('STL abre o painel e o resultado preenche horas e gramas', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Arquivo fatiado'), new File(['solid'], 'peca.stl'))
  await userEvent.click(await screen.findByRole('button', { name: 'Fatiar' }))
  await screen.findByText('Na fila (aguardando agente)')
  act(() => h.emit?.(job({
    status: 'done',
    result: { parsed: { hours: 3, materials: [{ grams: 42 }], warnings: [] }, outputPath: 'o', outputName: 'o.gcode.3mf', log: [] },
  })))
  expect(await screen.findByDisplayValue('3h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('42')
  expect(screen.getByRole('button', { name: 'Baixar G-code' })).toBeInTheDocument()
})

test('3MF não fatiado abre o painel em vez de aplicar', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const zip = zipSync({ '3D/3dmodel.model': strToU8('<model/>') })
  await userEvent.upload(screen.getByLabelText('Arquivo fatiado'), new File([zip as BlobPart], 'modelo.3mf'))
  expect(await screen.findByRole('button', { name: 'Fatiar' })).toBeInTheDocument()
  expect(screen.queryByText(/não está fatiado/)).toBeNull()
})
