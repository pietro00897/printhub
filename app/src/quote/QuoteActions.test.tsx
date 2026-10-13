import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { QuoteActions } from './QuoteActions'

const handlers = () => ({ onSave: vi.fn().mockResolvedValue(undefined), onWhatsApp: vi.fn().mockResolvedValue(undefined), onPdf: vi.fn().mockResolvedValue(undefined), onDuplicate: vi.fn().mockResolvedValue(undefined) })

test('rascunho: salvar e enviar', async () => {
  const h = handlers()
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Enviar WhatsApp' }))
  expect(h.onSave).toHaveBeenCalledOnce()
  expect(h.onWhatsApp).toHaveBeenCalledOnce()
})

test('congelado: troca Salvar por Duplicar', () => {
  render(<QuoteActions online frozen {...handlers()} />)
  expect(screen.queryByRole('button', { name: 'Salvar' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Duplicar' })).toBeInTheDocument()
})

test('offline: PDF desabilitado e aviso', () => {
  render(<QuoteActions online={false} frozen={false} {...handlers()} />)
  expect(screen.getByRole('button', { name: 'PDF' })).toBeDisabled()
  expect(screen.getByText(/WhatsApp vai só com o texto/)).toBeInTheDocument()
})

test('erro aparece para o usuário', async () => {
  const h = { ...handlers(), onPdf: vi.fn().mockRejectedValue(new Error('Falha no upload')) }
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'PDF' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Falha no upload')
})
