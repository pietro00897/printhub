import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { SliceControl } from './SliceControl'

const base = { blocker: null, onStart: vi.fn(), onCancel: vi.fn() }

test('parado: botão Fatiar no agente chama onStart', async () => {
  const onStart = vi.fn()
  render(<SliceControl {...base} onStart={onStart} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(onStart).toHaveBeenCalledOnce()
})

test('bloqueado: botão desativado com o motivo', () => {
  render(<SliceControl {...base} blocker="Fatiar precisa de internet" />)
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toBeDisabled()
  expect(screen.getByText('Fatiar precisa de internet')).toBeInTheDocument()
})

test('estados: enviando, na fila, fatiando e falha', () => {
  const { rerender } = render(<SliceControl {...base} state={{ status: 'sending' }} />)
  expect(screen.getByRole('button', { name: 'Enviando…' })).toBeDisabled()
  rerender(<SliceControl {...base} state={{ status: 'queued', jobId: 'j' }} />)
  expect(screen.getByText('Na fila (aguardando agente)')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()
  rerender(<SliceControl {...base} state={{ status: 'running', jobId: 'j', agentName: 'PC-Oficina', since: Date.now() }} />)
  expect(screen.getByText(/Fatiando no PC-Oficina… 0:0\d/)).toBeInTheDocument()
  rerender(<SliceControl {...base} state={{ status: 'failed', message: 'sem Orca' }} />)
  expect(screen.getByRole('alert')).toHaveTextContent('O fatiamento falhou: sem Orca.')
  expect(screen.getByRole('button', { name: /^Tentar de novo/ })).toBeInTheDocument()
})

test('com describedById o botão aponta para o aviso externo e não desenha o motivo', () => {
  render(<SliceControl {...base} blocker="Fatiar precisa de internet" describedById="aviso" />)
  const btn = screen.getByRole('button', { name: 'Fatiar no agente' })
  expect(btn).toBeDisabled()
  expect(btn).toHaveAttribute('aria-describedby', 'aviso')
  expect(screen.queryByText('Fatiar precisa de internet')).toBeNull()
})

const multi = { parts: 5, itemName: 'Kit', printerName: 'AD5X' }
afterEach(() => vi.useRealTimers())

test('mesa: botão, nome acessível e estados com o número de peças', () => {
  const { rerender } = render(<SliceControl {...base} multi={multi} />)
  expect(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (5 peças)' })).toHaveTextContent('Fatiar a mesa')
  rerender(<SliceControl {...base} multi={multi} state={{ status: 'running', jobId: 'j', agentName: 'PC', since: Date.now() }} />)
  expect(screen.getByRole('status')).toHaveTextContent(/^Fatiando 5 peças no PC…$/) // sem o relógio no anúncio
  expect(screen.getByText(/Fatiando 5 peças no PC… 0:0\d/)).toHaveAttribute('aria-hidden', 'true')
  rerender(<SliceControl {...base} multi={multi} state={{ status: 'done', parsed: { materials: [], warnings: [] } }} />)
  expect(screen.getByRole('status')).toHaveTextContent('Peso e tempo da mesa com 5 peças, pelo fatiamento.')
})

test('mesa: nao-cabe mostra o alerta com Tentar de novo e Separar em itens', async () => {
  const onSeparate = vi.fn()
  render(<SliceControl {...base} multi={multi} onSeparate={onSeparate} state={{ status: 'failed', message: 'nao-cabe: x' }} />)
  expect(screen.getByRole('alert')).toHaveTextContent('As 5 peças não cabem numa mesa da AD5X. Separe em itens ou escolha outra impressora.')
  expect(screen.getByRole('button', { name: /^Tentar de novo/ })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Separar em itens' }))
  expect(onSeparate).toHaveBeenCalledOnce()
})

test('sem multi, nao-cabe é um erro comum', () => {
  render(<SliceControl {...base} state={{ status: 'failed', message: 'nao-cabe: x' }} />)
  expect(screen.getByRole('alert')).toHaveTextContent('O fatiamento falhou: nao-cabe: x.')
  expect(screen.queryByRole('button', { name: 'Separar em itens' })).toBeNull()
})

test('aviso de fila parada aparece depois de 60 s (também para um arquivo)', () => {
  vi.useFakeTimers()
  render(<SliceControl {...base} state={{ status: 'queued', jobId: 'j', since: Date.now() }} />)
  expect(screen.queryByText(/Nenhum agente pegou/)).toBeNull()
  act(() => { vi.advanceTimersByTime(61_000) })
  expect(screen.getByText('Nenhum agente pegou o trabalho ainda. Confira se o agente está ligado.')).toBeInTheDocument()
})

test('foco: Cancelar ao iniciar, e volta ao botão ao cancelar', async () => {
  const { rerender } = render(<SliceControl {...base} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  rerender(<SliceControl {...base} state={{ status: 'queued', jobId: 'j' }} />)
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  rerender(<SliceControl {...base} />)
  expect(screen.getByRole('button', { name: 'Fatiar no agente' })).toHaveFocus()
})

test('foco: falha leva a Tentar de novo', async () => {
  const { rerender } = render(<SliceControl {...base} />)
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  rerender(<SliceControl {...base} state={{ status: 'running', jobId: 'j', agentName: 'PC', since: Date.now() }} />)
  rerender(<SliceControl {...base} state={{ status: 'failed', message: 'x' }} />)
  expect(screen.getByRole('button', { name: /^Tentar de novo/ })).toHaveFocus()
})
