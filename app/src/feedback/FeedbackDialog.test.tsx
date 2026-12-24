import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { FeedbackDialog } from './FeedbackDialog'

const details = () => ({ appVersion: '0.5.0', platform: 'web' as const, screen: '/', userAgent: 'x', errors: [] })

test('manda o relato com tipo e detalhes e agradece', async () => {
  const send = vi.fn().mockResolvedValue('sent')
  render(<FeedbackDialog onClose={() => {}} send={send} details={details} />)
  await userEvent.click(screen.getByLabelText('Ideia'))
  await userEvent.type(screen.getByLabelText('Sua mensagem'), 'Exportar para Excel')
  await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
  expect(send).toHaveBeenCalledWith({ kind: 'ideia', message: 'Exportar para Excel', includeDetails: true })
  expect(await screen.findByText('Recebido, obrigado!')).toBeInTheDocument()
})

test('sem internet avisa que ficou guardado', async () => {
  render(<FeedbackDialog onClose={() => {}} send={vi.fn().mockResolvedValue('queued')} details={details} />)
  await userEvent.type(screen.getByLabelText('O que aconteceu?'), 'Travou')
  await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
  expect(await screen.findByText('Guardado para enviar')).toBeInTheDocument()
})

test('pede o texto antes de enviar', async () => {
  const send = vi.fn()
  render(<FeedbackDialog onClose={() => {}} send={send} details={details} />)
  await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Escreva o que aconteceu')
  expect(send).not.toHaveBeenCalled()
})

test('mostra o erro do envio', async () => {
  render(<FeedbackDialog onClose={() => {}} send={vi.fn().mockRejectedValue(new Error('Muitos envios seguidos.'))} details={details} />)
  await userEvent.type(screen.getByLabelText('O que aconteceu?'), 'Travou')
  await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Muitos envios seguidos')
})
