import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { offerClientFor, resetClientOffers } from '../clients/clientOffer'
import type { Quote } from '../domain/types'
import { ChunkLoadError } from '../platform/loadChunk'
import { askIfSent, clearSentQuestion } from '../share/sentQuestion'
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

beforeEach(() => {
  clearSentQuestion()
  resetClientOffers()
})

const saved = (over: Partial<Quote> = {}): Quote => ({
  id: 'q1', customer: 'Maria', description: 'Vaso', channelId: 'c', packagingCents: 0, shippingCents: 0, overrides: {},
  status: 'draft', publicToken: 't', pdfUrl: null, snapshot: null, createdAt: '', updatedAt: '', deleted: false, ...over,
})

test('offline com PDF no aparelho: o botão vira "Baixar PDF" e o aviso diz que o link só vai com internet', async () => {
  const h = { ...handlers(), onDownloadPdf: vi.fn().mockResolvedValue(undefined) }
  render(<QuoteActions online={false} frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'Baixar PDF' }))
  expect(h.onDownloadPdf).toHaveBeenCalledOnce()
  expect(h.onPdf).not.toHaveBeenCalled()
  expect(screen.getByText(/PDF é gerado aqui no aparelho/)).toHaveTextContent('O link do PDF para o cliente só funciona com internet.')
})

test('online, se o PDF não sobe para a nuvem: mostra o erro e oferece baixar no aparelho', async () => {
  const h = { ...handlers(), onPdf: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')), onDownloadPdf: vi.fn().mockResolvedValue(undefined) }
  render(<QuoteActions online frozen={false} {...h} />)
  await userEvent.click(screen.getByRole('button', { name: 'PDF' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Baixar PDF no aparelho' }))
  expect(h.onDownloadPdf).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: 'Baixar PDF no aparelho' })).toBeNull()
})

test('depois de abrir o WhatsApp pergunta "Você enviou?": Sim congela, Não deixa rascunho', async () => {
  // relógio falso: a pergunta aparece ~600 ms depois de abrir, sem depender da velocidade da máquina
  vi.useFakeTimers()
  try {
    const h = { ...handlers(), onMarkSent: vi.fn().mockResolvedValue(undefined) }
    const { rerender } = render(<QuoteActions online frozen={false} {...h} quote={saved()} />)
    expect(screen.queryByText('Você enviou o orçamento?')).toBeNull()
    act(() => askIfSent('q1', 'whatsapp'))
    // ainda não: o WhatsApp está abrindo
    expect(screen.queryByText('Você enviou o orçamento?')).toBeNull()
    act(() => { vi.advanceTimersByTime(1500) })
    expect(screen.getByText('Você enviou o orçamento?')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sim, enviei' })) })
    expect(h.onMarkSent).toHaveBeenCalledOnce()

    act(() => askIfSent('q1', 'whatsapp'))
    rerender(<QuoteActions online frozen={false} {...h} quote={saved()} />)
    act(() => { vi.advanceTimersByTime(1500) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Não enviei' })) })
    expect(screen.queryByText('Você enviou o orçamento?')).toBeNull()
    expect(h.onMarkSent).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})

test('com o app em segundo plano (WhatsApp por cima) só pergunta quando a pessoa volta', async () => {
  vi.useFakeTimers()
  const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  try {
    render(<QuoteActions online frozen={false} {...handlers()} onMarkSent={vi.fn()} quote={saved()} />)
    act(() => askIfSent('q1', 'whatsapp'))
    act(() => { vi.advanceTimersByTime(5000) })
    expect(screen.queryByText('Você enviou o orçamento?')).toBeNull()
    hidden.mockReturnValue('visible')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByText('Você enviou o orçamento?')).toBeInTheDocument()
  } finally {
    hidden.mockRestore()
    vi.useRealTimers()
  }
})

test('pergunta de outro orçamento não aparece aqui', async () => {
  vi.useFakeTimers()
  try {
    render(<QuoteActions online frozen={false} {...handlers()} onMarkSent={vi.fn()} quote={saved()} />)
    act(() => askIfSent('outro', 'whatsapp'))
    act(() => { vi.advanceTimersByTime(5000) })
    expect(screen.queryByText('Você enviou o orçamento?')).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

test('orçamento enviado: "Cliente aprovou" e "Cliente recusou" na própria tela', async () => {
  const onStatus = vi.fn().mockResolvedValue(undefined)
  const { rerender } = render(<QuoteActions online frozen {...handlers()} quote={saved({ status: 'sent' })} onStatus={onStatus} />)
  await userEvent.click(screen.getByRole('button', { name: 'Cliente aprovou' }))
  expect(onStatus).toHaveBeenLastCalledWith('approved')
  await userEvent.click(screen.getByRole('button', { name: 'Cliente recusou' }))
  expect(onStatus).toHaveBeenLastCalledWith('rejected')

  // aprovado: mostra o próximo passo (Criar projeto) e dá para desfazer
  rerender(<QuoteActions online frozen {...handlers()} quote={saved({ status: 'approved' })} onStatus={onStatus} project={{ label: 'Criar projeto', onClick: vi.fn() }} />)
  expect(screen.queryByRole('button', { name: 'Cliente aprovou' })).toBeNull()
  expect(screen.getByText('Próximo passo: criar o projeto.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Criar projeto' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
  expect(onStatus).toHaveBeenLastCalledWith('sent')
})

test('rascunho não mostra aprovar/recusar', () => {
  render(<QuoteActions online frozen={false} {...handlers()} quote={saved()} onStatus={vi.fn()} />)
  expect(screen.queryByRole('button', { name: 'Cliente aprovou' })).toBeNull()
})

test('nome novo depois de salvar: oferece "Criar cliente" com WhatsApp opcional', async () => {
  const onCreateClient = vi.fn().mockResolvedValue(undefined)
  render(<QuoteActions online frozen={false} {...handlers()} quote={saved()} onCreateClient={onCreateClient} />)
  expect(screen.queryByRole('button', { name: 'Criar cliente' })).toBeNull()
  act(() => offerClientFor('q1', 'Maria'))
  expect(screen.getByText(/ainda não está em Clientes/)).toHaveTextContent('Maria ainda não está em Clientes.')
  const tel = screen.getByLabelText('WhatsApp (opcional)')
  expect(tel).toHaveAttribute('autocomplete', 'off')
  await userEvent.type(tel, '1234')
  expect(screen.getByRole('button', { name: 'Criar cliente' })).toBeDisabled()
  await userEvent.clear(tel)
  await userEvent.type(tel, '(32) 99999-1234')
  await userEvent.click(screen.getByRole('button', { name: 'Criar cliente' }))
  expect(onCreateClient).toHaveBeenCalledWith('(32) 99999-1234')
})

test('"Agora não" esconde a oferta e não pergunta de novo por esse nome', async () => {
  render(<QuoteActions online frozen={false} {...handlers()} quote={saved()} onCreateClient={vi.fn()} />)
  act(() => offerClientFor('q1', 'Maria'))
  await userEvent.click(screen.getByRole('button', { name: 'Agora não' }))
  expect(screen.queryByRole('button', { name: 'Criar cliente' })).toBeNull()
  act(() => offerClientFor('q1', 'maria'))
  expect(screen.queryByRole('button', { name: 'Criar cliente' })).toBeNull()
})

test('orçamento já ligado a um cliente não oferece criar', () => {
  render(<QuoteActions online frozen={false} {...handlers()} quote={saved({ clientId: 'c1' })} onCreateClient={vi.fn()} />)
  act(() => offerClientFor('q1', 'Maria'))
  expect(screen.queryByRole('button', { name: 'Criar cliente' })).toBeNull()
})
