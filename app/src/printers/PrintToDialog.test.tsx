import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Agent, Job, PrinterProfile, PrinterState, PrinterStatus } from '../domain/types'
import { putLocalFile } from '../files/fileStore'
import { newProject } from '../project/record'

const m = vi.hoisted(() => ({
  agents: [] as unknown[],
  statuses: new Map<string, unknown>(),
  sendCommand: vi.fn(),
  uploadJobFile: vi.fn(),
  emit: null as ((j: unknown) => void) | null,
  agentsError: null as string | null,
}))
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: m.agents, loading: false, error: m.agentsError, online: true, refresh: vi.fn() }) }))
vi.mock('./usePrinterStatus', () => ({ usePrinterStatus: () => ({ statuses: m.statuses, loading: false, error: null }) }))
vi.mock('./printersClient', async (orig) => ({ ...(await orig<typeof import('./printersClient')>()), sendCommand: m.sendCommand }))
vi.mock('../agents/jobsClient', () => ({
  uploadJobFile: m.uploadJobFile,
  getJob: vi.fn(async () => null),
  watchJob: vi.fn((_id: string, cb: (j: unknown) => void) => { m.emit = cb; return () => {} }),
}))

import { PrintToDialog } from './PrintToDialog'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

const prof = (id: string, name: string) => ({ id, name, powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false }) as unknown as PrinterProfile
const agentWith = (printers: { printerId: string; caps: string[] }[], patch: Partial<Agent> = {}): Agent =>
  ({ id: 'a1', name: 'PC', locationId: null, platform: 'x', version: '1', capabilities: [], presets: {}, paused: false, lastSeen: new Date().toISOString(), createdAt: '',
    printers: printers.map((p) => ({ printerId: p.printerId, driver: 'flashforge', capabilities: p.caps, cameraStreamUrl: null })), ...patch }) as Agent
const status = (printerId: string, state: PrinterState): PrinterStatus => ({
  printerId, agentId: 'a1', state, progress: 0, fileName: null, elapsedS: null, remainingS: null, nozzle: 25, nozzleTarget: 0, bed: 24, bedTarget: 0,
  light: null, message: null, snapshotPath: null, aiState: 'off', aiScore: null, updatedAt: new Date().toISOString(),
})
const job = (patch: Partial<Job>) => ({ id: 'j1', kind: 'printer', status: 'queued', error: null, ...patch }) as Job

const clickImprimir = async () => {
  const btn = await screen.findByRole('button', { name: 'Imprimir' })
  await waitFor(() => expect(btn).toBeEnabled()) // habilita só quando a impressora carrega
  await userEvent.click(btn)
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
  await db.printers.clear()
  await repo.printers.save(prof('p1', 'AD5X'))
  await repo.printers.save(prof('p2', 'Neptune'))
  await repo.printers.save(prof('p3', 'Ocupada'))
  await repo.printers.save(prof('p4', 'Sem upload'))
  m.agents = [agentWith([
    { printerId: 'p1', caps: ['upload', 'ifs', 'pause'] },
    { printerId: 'p2', caps: ['upload'] },
    { printerId: 'p3', caps: ['upload'] },
    { printerId: 'p4', caps: ['pause'] },
  ])]
  m.statuses = new Map([['p1', status('p1', 'idle')], ['p2', status('p2', 'finished')], ['p3', status('p3', 'printing')], ['p4', status('p4', 'idle')]])
  m.sendCommand.mockReset().mockResolvedValue('j1')
  m.uploadJobFile.mockReset().mockResolvedValue({ id: 'u', path: 'uid/u/input.gcode' })
  m.emit = null
  m.agentsError = null
})

test('lista só impressoras online, livres e com upload', async () => {
  render(<PrintToDialog source={{ jobFilesPath: 'u/j/x.gcode' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  const select = await screen.findByRole('combobox', { name: 'Impressora' })
  expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['AD5X', 'Neptune'])
})

test('agente offline ou pausado: sem impressoras', async () => {
  m.agents = [agentWith([{ printerId: 'p1', caps: ['upload'] }], { lastSeen: new Date(Date.now() - 3600_000).toISOString() })]
  render(<PrintToDialog source={{ jobFilesPath: 'x' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  expect(await screen.findByText('Nenhuma impressora online e livre com envio de arquivos.')).toBeInTheDocument()
})

test('IFS com mais de 1 ferramenta: selects de slot (padrão 1,2,3...) vão no payload', async () => {
  render(<PrintToDialog source={{ jobFilesPath: 'u/j/x.gcode' }} fileName="x.gcode" toolCount={3} projectId="pr1" partId="pt1" onClose={vi.fn()} />)
  expect(await screen.findByRole('combobox', { name: 'Slot da ferramenta 3' })).toHaveValue('3')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Slot da ferramenta 1' }), '4')
  await userEvent.click(screen.getByRole('button', { name: 'Imprimir' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', {
    action: 'print', path: 'u/j/x.gcode', fileName: 'x.gcode', projectId: 'pr1', partId: 'pt1', ifs: { toolSlots: [4, 2, 3] },
  }))
  expect(m.uploadJobFile).not.toHaveBeenCalled()
})

test('só as ferramentas usadas ganham select; o slot vai na posição do índice original', async () => {
  render(<PrintToDialog source={{ jobFilesPath: 'u/j/x.gcode' }} fileName="x.gcode" toolCount={3} tools={[0, 2]} onClose={vi.fn()} />)
  expect(await screen.findByRole('combobox', { name: 'Slot da ferramenta 3' })).toHaveValue('3')
  expect(screen.getByRole('combobox', { name: 'Slot da ferramenta 1' })).toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: 'Slot da ferramenta 2' })).not.toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Slot da ferramenta 3' }), '4')
  await userEvent.click(screen.getByRole('button', { name: 'Imprimir' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', expect.objectContaining({ ifs: { toolSlots: [1, 2, 4] } })))
})

test('uma única ferramenta de índice alto ainda pede o slot (o mapeamento precisa do índice original)', async () => {
  render(<PrintToDialog source={{ jobFilesPath: 'p' }} fileName="x.gcode" toolCount={3} tools={[2]} onClose={vi.fn()} />)
  expect(await screen.findByRole('combobox', { name: 'Slot da ferramenta 3' })).toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: 'Slot da ferramenta 1' })).not.toBeInTheDocument()
})

test('impressora com status velho (> 150 s) não é elegível', async () => {
  m.statuses = new Map([['p1', { ...status('p1', 'idle'), updatedAt: new Date(Date.now() - 200_000).toISOString() }], ['p2', status('p2', 'finished')]])
  render(<PrintToDialog source={{ jobFilesPath: 'x' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  const select = await screen.findByRole('combobox', { name: 'Impressora' })
  expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Neptune'])
})

test('1 ferramenta ou sem IFS: sem selects de slot e sem ifs no payload', async () => {
  render(<PrintToDialog source={{ jobFilesPath: 'p' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  await screen.findByRole('combobox', { name: 'Impressora' })
  expect(screen.queryByRole('combobox', { name: /Slot/ })).not.toBeInTheDocument()
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Impressora' }), 'p2')
  await userEvent.click(screen.getByRole('button', { name: 'Imprimir' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p2', { action: 'print', path: 'p', fileName: 'x.gcode' }))
})

test('arquivo local: sobe para o job-files e depois manda o print', async () => {
  const localId = await putLocalFile('pr1', new Uint8Array([1, 2, 3]).buffer, 'text/plain')
  render(<PrintToDialog source={{ localFileId: localId }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  await clickImprimir()
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalled())
  expect(m.uploadJobFile).toHaveBeenCalledTimes(1)
  expect(m.uploadJobFile.mock.calls[0][1]).toBe('x.gcode')
  expect(m.sendCommand.mock.calls[0][1]).toMatchObject({ action: 'print', path: 'uid/u/input.gcode', cleanup: true })
})

test('saída do fatiamento (job-files existente) não pede limpeza ao agente', async () => {
  render(<PrintToDialog source={{ jobFilesPath: 'u/j/output.gcode.3mf' }} fileName="x.gcode.3mf" toolCount={1} onClose={vi.fn()} />)
  await clickImprimir()
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalled())
  expect(m.sendCommand.mock.calls[0][1]).not.toHaveProperty('cleanup')
})

test('arquivo local ausente mostra erro e não envia', async () => {
  render(<PrintToDialog source={{ localFileId: 'nope' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  await clickImprimir()
  expect(await screen.findByRole('alert')).toHaveTextContent('Arquivo não encontrado neste aparelho.')
  expect(m.sendCommand).not.toHaveBeenCalled()
})

test('com peça: job concluído vira peça Imprimindo e projeto Imprimindo', async () => {
  const p = newProject({ printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS })
  const part = { id: 'pt1', name: 'Vaso', printerId: '', printHours: 1, quantity: 1, reprints: 0, materials: [], status: 'todo' as const, fileIds: [] }
  await repo.projects.save({ ...p, id: 'pr1', status: 'queued', parts: [part] })
  render(<PrintToDialog source={{ jobFilesPath: 'p' }} fileName="x.gcode" toolCount={1} projectId="pr1" partId="pt1" onClose={vi.fn()} />)
  await clickImprimir()
  await screen.findByText('Enviando para a impressora…')
  expect((await repo.projects.get('pr1'))!.parts[0].status).toBe('todo') // ainda não confirmou o início
  act(() => m.emit?.(job({ status: 'done' })))
  expect(await screen.findByText('Impressão iniciada.')).toBeInTheDocument()
  await waitFor(async () => {
    const cur = (await repo.projects.get('pr1'))!
    expect([cur.status, cur.parts[0].status]).toEqual(['printing', 'printing'])
  })
})

test('agentes não carregaram: diz isso em vez de "nenhuma impressora"', async () => {
  m.agents = []
  m.agentsError = 'Não consegui carregar os agentes. Confira a internet.'
  render(<PrintToDialog source={{ jobFilesPath: 'x' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  expect(await screen.findByRole('status')).toHaveTextContent('Não consegui carregar os agentes. Confira a internet.')
})

test('falha de rede ao enviar: frase em português', async () => {
  m.sendCommand.mockRejectedValue(new TypeError('Failed to fetch'))
  render(<PrintToDialog source={{ jobFilesPath: 'p' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  await clickImprimir()
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor. Confira a internet e tente de novo.')
})

test('job falhou com erro em inglês: mostra frase em português', async () => {
  render(<PrintToDialog source={{ jobFilesPath: 'p' }} fileName="x.gcode" toolCount={1} onClose={vi.fn()} />)
  await clickImprimir()
  await screen.findByText('Enviando para a impressora…')
  act(() => m.emit?.(job({ status: 'failed', error: 'Printer is busy' })))
  expect(await screen.findByRole('alert')).toHaveTextContent('Falhou: a impressora recusou o arquivo.')
})

test('job falhou: mostra o erro e não muda a peça', async () => {
  const p = newProject({ printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS })
  await repo.projects.save({ ...p, id: 'pr1', status: 'approved', parts: [{ id: 'pt1', name: 'V', printerId: '', printHours: 1, quantity: 1, reprints: 0, materials: [], status: 'todo', fileIds: [] }] })
  render(<PrintToDialog source={{ jobFilesPath: 'p' }} fileName="x.gcode" toolCount={1} projectId="pr1" partId="pt1" onClose={vi.fn()} />)
  await clickImprimir()
  await screen.findByText('Enviando para a impressora…')
  act(() => m.emit?.(job({ status: 'failed', error: 'A impressora está ocupada.' })))
  expect(await screen.findByRole('alert')).toHaveTextContent('Falhou: A impressora está ocupada.')
  expect((await repo.projects.get('pr1'))!.parts[0].status).toBe('todo')
})
