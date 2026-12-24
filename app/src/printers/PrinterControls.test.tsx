import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Job, PrinterCapability, PrinterState, PrinterStatus } from '../domain/types'

const m = vi.hoisted(() => ({ sendCommand: vi.fn(), job: null as unknown }))
vi.mock('./printersClient', () => ({ sendCommand: m.sendCommand }))
vi.mock('../agents/useJob', () => ({ useJob: () => m.job }))

import { PrinterControls } from './PrinterControls'

const status = (state: PrinterState, patch: Partial<PrinterStatus> = {}): PrinterStatus => ({
  printerId: 'p1', agentId: 'a1', state, progress: 0, fileName: 'peça.gcode', elapsedS: null, remainingS: null,
  nozzle: 25, nozzleTarget: 0, bed: 24, bedTarget: 0, light: false, message: null, snapshotPath: null, aiState: 'off', aiScore: null, updatedAt: '', ...patch,
})
const ALL: PrinterCapability[] = ['pause', 'temp', 'light', 'jog', 'home', 'homeAxes']

beforeEach(() => {
  m.sendCommand.mockReset().mockResolvedValue('j1')
  m.job = null
})

const renderC = (state: PrinterState, caps: PrinterCapability[] = ALL, patch: Partial<PrinterStatus> = {}) =>
  render(<PrinterControls printerId="p1" status={status(state, patch)} capabilities={caps} />)

test('sem capabilities não mostra controles', () => {
  renderC('idle', [])
  expect(screen.queryByText('Pausar')).not.toBeInTheDocument()
  expect(screen.queryByText('Aplicar')).not.toBeInTheDocument()
  expect(screen.queryByText('Mover eixos')).not.toBeInTheDocument()
  expect(screen.queryByRole('switch')).not.toBeInTheDocument()
})

test('pausar envia o comando e mostra o estado do job', async () => {
  renderC('printing')
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'pause', fileName: 'peça.gcode' }))
  expect(await screen.findByText('Pausar: enviando…')).toBeInTheDocument()
  m.job = { status: 'failed', error: 'Impressora sem resposta.' } as Job
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  expect(await screen.findByText('Pausar: falhou (Impressora sem resposta.)')).toBeInTheDocument()
})

test('pausada mostra Retomar', async () => {
  renderC('paused')
  fireEvent.click(screen.getByRole('button', { name: 'Retomar' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'resume', fileName: 'peça.gcode' }))
})

test('cancelar pede confirmação', async () => {
  renderC('printing')
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.getByText('Cancelar a impressão de peça.gcode?')).toBeInTheDocument()
  expect(m.sendCommand).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
  expect(m.sendCommand).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'cancel', fileName: 'peça.gcode' }))
})

test('temperatura: valida limites, confirma acima de 260/100 e envia', async () => {
  renderC('idle')
  fireEvent.change(screen.getByLabelText('Temperatura do bico'), { target: { value: '310' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar bico' }))
  expect(screen.getByRole('alert')).toHaveTextContent('0 a 300')
  fireEvent.change(screen.getByLabelText('Temperatura do bico'), { target: { value: '215' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar bico' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'temp', target: 'nozzle', value: 215 }))
  m.sendCommand.mockClear()
  fireEvent.change(screen.getByLabelText('Temperatura da mesa'), { target: { value: '110' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar mesa' }))
  expect(m.sendCommand).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'temp', target: 'bed', value: 110 }))
})

test('luz alterna', async () => {
  renderC('idle')
  fireEvent.click(screen.getByRole('switch'))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'light', on: true }))
})

test('jog envia o payload e home por eixo exige homeAxes', async () => {
  renderC('idle')
  expect(screen.getByText('Confira que a mesa está livre.')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'X mais 10 mm' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'jog', axis: 'x', mm: 10 }))
  fireEvent.click(screen.getByRole('button', { name: 'Z menos 0.1 mm' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'jog', axis: 'z', mm: -0.1 }))
  fireEvent.click(screen.getByRole('button', { name: 'Home Y' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'home', axes: ['y'] }))
})

test('sem homeAxes: um único Home com axes []', async () => {
  renderC('idle', ['jog', 'home'])
  expect(screen.queryByRole('button', { name: 'Home X' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Home' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'home', axes: [] }))
})

test.each(['printing', 'paused'] as const)('jog e home bloqueados com a impressora %s', (state) => {
  renderC(state)
  expect(screen.getByRole('button', { name: 'X mais 1 mm' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Home todos' })).toBeDisabled()
})

test('erro ao criar o job aparece', async () => {
  m.sendCommand.mockRejectedValue(new Error('Sem sessão ativa'))
  renderC('printing')
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  expect(await screen.findByText('Sua sessão expirou. Entre de novo.')).toBeInTheDocument()
})

test('erro do job em inglês vira português', async () => {
  m.job = { status: 'failed', error: 'Connection refused by printer' } as Job
  m.sendCommand.mockResolvedValue('j1')
  renderC('printing')
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  expect(await screen.findByText('Pausar: falhou (a impressora recusou o comando)')).toBeInTheDocument()
})

test('falha de rede ao enviar o comando aparece em português', async () => {
  m.sendCommand.mockRejectedValue(new TypeError('Failed to fetch'))
  renderC('printing')
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  expect(await screen.findByText('Sem conexão com o servidor. Confira a internet e tente de novo.')).toBeInTheDocument()
})

test('sem arquivo no status, pausar não leva fileName (o agente mantém o comportamento antigo)', async () => {
  renderC('printing', ALL, { fileName: null })
  fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
  await waitFor(() => expect(m.sendCommand).toHaveBeenCalledWith('p1', { action: 'pause' }))
})

test('status velho (> 150 s) conta como offline: pausar e mover ficam bloqueados', () => {
  const old = new Date(Date.now() - 200_000).toISOString()
  renderC('printing', ALL, { updatedAt: old })
  expect(screen.getByRole('button', { name: 'Pausar' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
  expect(screen.getByText('Impressora sem resposta.')).toBeInTheDocument()
})
