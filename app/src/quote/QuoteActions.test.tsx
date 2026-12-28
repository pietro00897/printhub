import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ChunkLoadError } from '../platform/loadChunk'
import { QuoteActions } from './QuoteActions'
import { friendlyError } from './friendlyError'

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

const pending = () => {
  let finish: () => void = () => {}
  const p = new Promise<void>((r) => { finish = r })
  return { p, finish }
}

test('PDF em curso: só o botão PDF vira "Gerando PDF…" com aria-busy', async () => {
  const d = pending()
  const h = { ...handlers(), onPdf: vi.fn(() => d.p) }
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'PDF' }))
  const pdf = screen.getByRole('button', { name: 'Gerando PDF…' })
  expect(pdf).toHaveAttribute('aria-busy', 'true')
  // rótulo visível curto: "Gerando PDF…" quebrava o botão em 2 linhas a 360 px
  expect(pdf).toHaveTextContent(/^Gerando…$/)
  expect(pdf.className).toContain('whitespace-nowrap')
  expect(screen.getByRole('button', { name: 'Enviar WhatsApp' })).not.toHaveAttribute('aria-busy')
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  d.finish()
  expect(await screen.findByRole('button', { name: 'PDF' })).not.toHaveAttribute('aria-busy')
})

test('WhatsApp em curso: o botão vira "Preparando envio…" com aria-busy e o PDF segue só desativado', async () => {
  const d = pending()
  const h = { ...handlers(), onWhatsApp: vi.fn(() => d.p) }
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'Enviar WhatsApp' }))
  expect(screen.getByRole('button', { name: 'Preparando envio…' })).toHaveAttribute('aria-busy', 'true')
  const pdf = screen.getByRole('button', { name: 'PDF' })
  expect(pdf).toBeDisabled()
  expect(pdf).not.toHaveAttribute('aria-busy')
  d.finish()
  expect(await screen.findByRole('button', { name: 'Enviar WhatsApp' })).toBeEnabled()
})

test('falha ao baixar o jsPDF mostra a mensagem em português', async () => {
  const h = { ...handlers(), onPdf: vi.fn().mockRejectedValue(new ChunkLoadError()) }
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'PDF' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível gerar o PDF. Verifique a conexão e tente de novo.')
})

test('erro de rede e do Storage aparecem em português', () => {
  expect(friendlyError(new TypeError('Failed to fetch'))).toBe('Sem conexão com o servidor. Confira a internet e tente de novo.')
  const storage = new Error('Bucket not found')
  storage.name = 'StorageApiError'
  expect(friendlyError(storage)).toBe('Não foi possível enviar o PDF agora. Tente de novo em instantes.')
  expect(friendlyError(new Error('Orçamento sem cálculo.'))).toBe('Orçamento sem cálculo.')
})

test('bloqueado (orçamento sem tempo e gramas): salvar, WhatsApp e PDF desligados, com o motivo', () => {
  render(<QuoteActions online frozen={false} {...handlers()} blocked="Preencha o tempo e os gramas para salvar e enviar." />)
  for (const name of ['Salvar', 'Enviar WhatsApp', 'PDF']) {
    const btn = screen.getByRole('button', { name })
    expect(btn).toBeDisabled()
    expect(btn).toHaveAccessibleDescription('Preencha o tempo e os gramas para salvar e enviar.')
  }
})
