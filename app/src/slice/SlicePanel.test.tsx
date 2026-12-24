import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Agent, Job, SliceResult } from '../domain/types'

const h = vi.hoisted(() => ({
  emit: null as ((job: unknown) => void) | null,
  createSliceJob: vi.fn(),
  cancelJob: vi.fn(async () => {}),
  downloadUrl: vi.fn(async () => 'https://signed/out'),
  getJob: vi.fn(),
}))
vi.mock('../agents/jobsClient', () => ({
  createSliceJob: h.createSliceJob,
  cancelJob: h.cancelJob,
  downloadUrl: h.downloadUrl,
  getJob: (id: string) => h.getJob(id),
  watchJob: vi.fn((_id: string, cb: (job: unknown) => void) => {
    h.emit = cb
    return () => { h.emit = null }
  }),
}))

vi.mock('../printers/PrintToDialog', () => ({
  PrintToDialog: (p: { source: { jobFilesPath?: string }; fileName: string; toolCount: number; projectId?: string; partId?: string; onClose: () => void }) => (
    <div role="dialog" aria-label="Imprimir em…">{`${p.source.jobFilesPath}|${p.fileName}|${p.toolCount}|${p.projectId ?? ''}|${p.partId ?? ''}`}<button onClick={p.onClose}>fechar-dialogo</button></div>
  ),
}))

import { SlicePanel } from './SlicePanel'
import { TEST_PRINTERS } from '../test/fixtures'

const bare = TEST_PRINTERS.find((p) => p.id === 'seed-printer-ad5x')!
const printer = { ...bare, slicePresets: { machine: 'AD5X 0.4', process: '0.20 Standard' } }
const agent = (patch: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'PC Casa A', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca-flashforge'],
  presets: { 'orca-flashforge': { machine: ['AD5X 0.4'], process: ['0.20 Standard'], filament: ['PLA'] } },
  paused: false, lastSeen: new Date().toISOString(), createdAt: '', ...patch,
})
const result: SliceResult = {
  parsed: { hours: 2, materials: [{ grams: 50 }], warnings: [] },
  outputPath: 'u1/j1/peca.gcode.3mf', outputName: 'peca.gcode.3mf', log: ['linha 1', 'linha 2'],
}
const job = (patch: Partial<Job> = {}): Job => ({
  id: 'j1', kind: 'slice', status: 'queued', requires: 'slice:orca-flashforge', payload: { slicer: 'orca-flashforge', inputPath: 'p', fileName: 'peca.stl', machine: '', process: '', filaments: [], plate: 0 },
  result: null, error: null, agentId: null, attempts: 0, createdAt: new Date().toISOString(), claimedAt: null, heartbeatAt: null, finishedAt: null, ...patch,
})
const file = new File(['solid'], 'peca.stl')
const push = (j: Job) => act(() => { h.emit?.(j) })

beforeEach(() => {
  vi.clearAllMocks()
  h.emit = null
  h.createSliceJob.mockResolvedValue(job())
  h.getJob.mockImplementation(async (id: string) => job({ id }))
})

test('sem agente capaz desabilita Fatiar e explica', () => {
  render(<SlicePanel file={file} printer={printer} agents={[agent({ capabilities: ['slice:orca'] })]} onResult={() => {}} />)
  expect(screen.getByRole('button', { name: 'Fatiar' })).toBeDisabled()
  expect(screen.getByText('Nenhum agente com Orca-Flashforge visto nas últimas 24 h')).toBeInTheDocument()
})

test('offline desabilita Fatiar', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={() => {}} />)
  expect(screen.getByRole('button', { name: 'Fatiar' })).toBeDisabled()
  expect(screen.getByText('Fatiar precisa de internet')).toBeInTheDocument()
  vi.restoreAllMocks()
})

test('fatiar cria o job com os perfis e mostra a fila', async () => {
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={() => {}} />)
  await userEvent.selectOptions(screen.getByLabelText('Perfil de máquina'), 'AD5X 0.4')
  await userEvent.selectOptions(screen.getByLabelText('Perfil de processo'), '0.20 Standard')
  await userEvent.selectOptions(screen.getByLabelText('Perfil de filamento'), 'PLA')
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar' }))
  expect(h.createSliceJob).toHaveBeenCalledWith(file, { slicer: 'orca-flashforge', machine: 'AD5X 0.4', process: '0.20 Standard', filaments: ['PLA'], plate: 0 })
  expect(await screen.findByText('Na fila (aguardando agente)')).toBeInTheDocument()
})

test('rodando mostra o agente e o tempo; cancelar chama cancelJob', async () => {
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar' }))
  await screen.findByText('Na fila (aguardando agente)')
  push(job({ status: 'running', agentId: 'a1', claimedAt: new Date(Date.now() - 80_000).toISOString() }))
  expect(await screen.findByText(/Fatiando no PC Casa A… 1:\d\d/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(h.cancelJob).toHaveBeenCalledWith('j1')
})

test('pronto entrega o resultado uma vez e oferece baixar o G-code', async () => {
  const onResult = vi.fn()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={onResult} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar' }))
  await screen.findByText('Na fila (aguardando agente)')
  push(job({ status: 'done', result, agentId: 'a1' }))
  expect(await screen.findByText('Pronto')).toBeInTheDocument()
  expect(onResult).toHaveBeenCalledTimes(1)
  expect(onResult).toHaveBeenCalledWith(result)
  await userEvent.click(screen.getByRole('button', { name: 'Baixar G-code' }))
  expect(h.downloadUrl).toHaveBeenCalledWith('u1/j1/peca.gcode.3mf')
  expect(open).toHaveBeenCalledWith('https://signed/out', '_blank')
  open.mockRestore()
})

test('falhou mostra a mensagem, o log e tenta de novo', async () => {
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar' }))
  await screen.findByText('Na fila (aguardando agente)')
  push(job({ status: 'failed', error: 'Perfil não encontrado', result: { ...result, log: ['erro x'] } }))
  expect(await screen.findByText('Falhou: Perfil não encontrado')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ver log' }))
  expect(screen.getByText('erro x')).toBeInTheDocument()
  h.createSliceJob.mockResolvedValueOnce(job({ id: 'j2' }))
  await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(h.createSliceJob).toHaveBeenCalledTimes(2)
  expect(await screen.findByText('Na fila (aguardando agente)')).toBeInTheDocument()
})

test('erro ao enviar aparece como falha', async () => {
  h.createSliceJob.mockRejectedValueOnce(new Error('Arquivo grande demais para fatiar pela nuvem (máx. 50 MB)'))
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar' }))
  expect(await screen.findByText(/Falhou: Arquivo grande demais/)).toBeInTheDocument()
})

test('anexar G-code baixa o arquivo e entrega ao fluxo de anexos', async () => {
  const onAttachOutput = vi.fn(async () => {})
  vi.stubGlobal('fetch', vi.fn(async () => new Response('gcode', { status: 200 })))
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={() => {}} onAttachOutput={onAttachOutput} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar' }))
  await screen.findByText('Na fila (aguardando agente)')
  push(job({ status: 'done', result, agentId: 'a1' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Anexar G-code ao projeto' }))
  expect(fetch).toHaveBeenCalledWith('https://signed/out')
  expect(onAttachOutput).toHaveBeenCalledTimes(1)
  expect((onAttachOutput.mock.calls[0] as unknown as [File])[0].name).toBe('peca.gcode.3mf')
  vi.unstubAllGlobals()
})

test('pronto oferece "Imprimir em…" com o G-code do job e o contexto da peça', async () => {
  render(<SlicePanel file={file} printer={printer} agents={[agent()]} onResult={() => {}} printContext={{ projectId: 'pr1', partId: 'pt1' }} />)
  expect(screen.queryByRole('button', { name: 'Imprimir em…' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar' }))
  await screen.findByText('Na fila (aguardando agente)')
  push(job({ status: 'done', result, agentId: 'a1' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Imprimir em…' }))
  expect(screen.getByRole('dialog', { name: 'Imprimir em…' })).toHaveTextContent('u1/j1/peca.gcode.3mf|peca.gcode.3mf|1|pr1|pt1')
  await userEvent.click(screen.getByText('fechar-dialogo'))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('campos de perfil vazios: Fatiar desabilitado com o motivo; preencher habilita', async () => {
  render(<SlicePanel file={file} printer={bare} agents={[agent()]} onResult={() => {}} />)
  expect(screen.getByRole('button', { name: 'Fatiar' })).toBeDisabled()
  expect(screen.getByText('Escolha os perfis de máquina e processo acima')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Perfil de máquina'), 'AD5X 0.4')
  expect(screen.getByText('Escolha o perfil de processo acima')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Perfil de processo'), '0.20 Standard')
  expect(screen.getByRole('button', { name: 'Fatiar' })).toBeEnabled()
})

test('só a máquina vazia pede o perfil de máquina', () => {
  render(<SlicePanel file={file} printer={{ ...bare, slicePresets: { process: '0.20 Standard' } }} agents={[agent()]} onResult={() => {}} />)
  expect(screen.getByText('Escolha o perfil de máquina acima')).toBeInTheDocument()
})

test('perfil que nenhum agente publicou bloqueia', () => {
  render(<SlicePanel file={file} printer={{ ...bare, slicePresets: { machine: 'Sumiu', process: '0.20 Standard' } }} agents={[agent()]} onResult={() => {}} />)
  expect(screen.getByRole('button', { name: 'Fatiar' })).toBeDisabled()
  expect(screen.getByText('O perfil “Sumiu” não está em nenhum agente')).toBeInTheDocument()
})
