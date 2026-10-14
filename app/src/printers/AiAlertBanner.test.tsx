import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { AiAlert, PrinterStatus } from '../domain/types'

const m = vi.hoisted(() => ({ pause: vi.fn(), ignore: vi.fn(), notify: vi.fn(), snap: vi.fn() }))
vi.mock('./aiClient', () => ({ pauseFromAlert: m.pause, ignoreAlert: m.ignore }))
vi.mock('./printersClient', () => ({ snapshotUrl: m.snap }))
vi.mock('./useAiAlerts', () => ({ notifyAlertsChanged: m.notify }))

import { AiAlertBanner } from './AiAlertBanner'

const NOW = new Date('2026-10-14T12:00:00Z').getTime()
const alert = (patch: Partial<AiAlert> = {}): AiAlert => ({
  id: 'a1', printerId: 'p1', createdAt: new Date(NOW - 60_000).toISOString(), score: 0.72, snapshotPath: 'u/p1/a1.jpg', status: 'open', resolvedAt: null, resolvedBy: null, ...patch,
})
const status = { fileName: 'peça.gcode' } as PrinterStatus

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  m.pause.mockReset().mockResolvedValue(undefined)
  m.ignore.mockReset().mockResolvedValue(undefined)
  m.notify.mockReset()
  m.snap.mockReset().mockResolvedValue('https://s/a.jpg')
})
afterEach(() => vi.useRealTimers())

test('mostra foto, há N min, score e a contagem regressiva que anda com o tempo', async () => {
  render(<AiAlertBanner alert={alert()} status={status} state="printing" autoPauseMin={5} />)
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(screen.getByAltText('Foto do alerta')).toHaveAttribute('src', 'https://s/a.jpg')
  expect(screen.getByText(/Detectado há 1 min · score 0,72/)).toBeInTheDocument()
  expect(screen.getByText('Pausa automática em 4 min')).toBeInTheDocument()
  await act(async () => { await vi.advanceTimersByTimeAsync(3 * 60_000) })
  expect(screen.getByText('Pausa automática em 1 min')).toBeInTheDocument()
  await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60_000) })
  expect(screen.getByText('Pausando automaticamente…')).toBeInTheDocument()
})

test('autoPauseMin 0: sem contagem', () => {
  render(<AiAlertBanner alert={alert()} status={status} state="printing" autoPauseMin={0} />)
  expect(screen.queryByText(/Pausa automática/)).not.toBeInTheDocument()
})

test('Pausar agora usa o fileName do status, mostra envio e avisa os outros', async () => {
  let done: () => void = () => {}
  m.pause.mockReturnValue(new Promise<void>((r) => { done = r }))
  render(<AiAlertBanner alert={alert()} status={status} state="printing" autoPauseMin={5} />)
  fireEvent.click(screen.getByRole('button', { name: 'Pausar agora' }))
  expect(m.pause).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), 'peça.gcode')
  expect(screen.getByRole('button', { name: 'Pausando…' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Está tudo bem' })).toBeDisabled()
  await act(async () => { done() })
  expect(m.notify).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Pausar agora' })).toBeEnabled()
})

test('Está tudo bem ignora; erro aparece', async () => {
  m.ignore.mockRejectedValueOnce(new Error('falhou'))
  render(<AiAlertBanner alert={alert()} status={status} state="printing" autoPauseMin={5} />)
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Está tudo bem' })) })
  expect(m.ignore).toHaveBeenCalledWith('a1')
  expect(screen.getByRole('alert')).toHaveTextContent('falhou')
  expect(m.notify).not.toHaveBeenCalled()
})

test('impressora offline/sem resposta: mostra o alerta mas desabilita Pausar agora', () => {
  render(<AiAlertBanner alert={alert()} status={status} state="offline" autoPauseMin={5} />)
  expect(screen.getByRole('button', { name: 'Pausar agora' })).toBeDisabled()
  expect(screen.getByText('Impressora sem resposta')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Está tudo bem' })).toBeEnabled()
})
