import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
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
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
})

test('com describedById o botão aponta para o aviso externo e não desenha o motivo', () => {
  render(<SliceControl {...base} blocker="Fatiar precisa de internet" describedById="aviso" />)
  const btn = screen.getByRole('button', { name: 'Fatiar no agente' })
  expect(btn).toBeDisabled()
  expect(btn).toHaveAttribute('aria-describedby', 'aviso')
  expect(screen.queryByText('Fatiar precisa de internet')).toBeNull()
})
