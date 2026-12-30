import { useSyncExternalStore } from 'react'

// Pergunta "Você enviou o orçamento?" depois de abrir o WhatsApp (ou compartilhar o PDF).
// Fica só na memória: se a pessoa não responder, o orçamento continua rascunho.
// Fora do componente porque salvar um orçamento novo troca de rota e remonta a tela.

export type SentVia = 'whatsapp' | 'pdf'

export interface SentQuestion {
  quoteId: string
  via: SentVia
  at: number
}

/** Depois disso a pergunta já não faz sentido (a pessoa saiu e voltou outro dia). */
export const SENT_QUESTION_TTL_MS = 30 * 60_000

let current: SentQuestion | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function askIfSent(quoteId: string, via: SentVia, now = Date.now()): void {
  current = { quoteId, via, at: now }
  emit()
}

export function clearSentQuestion(quoteId?: string): void {
  if (!current || (quoteId && current.quoteId !== quoteId)) return
  current = null
  emit()
}

export function pendingSentQuestion(quoteId: string | undefined, now = Date.now()): SentQuestion | null {
  if (!current || !quoteId || current.quoteId !== quoteId) return null
  return now - current.at > SENT_QUESTION_TTL_MS ? null : current
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useSentQuestion(quoteId: string | undefined): SentQuestion | null {
  return useSyncExternalStore(subscribe, () => pendingSentQuestion(quoteId))
}
