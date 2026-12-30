import { useSyncExternalStore } from 'react'
import { clientNameKey } from './clients'

// Depois de salvar um orçamento com um nome que não está em Clientes, a tela oferece "Criar cliente".
// Só na memória: "Agora não" vale para aquele nome até o app fechar.

let offeredQuoteId: string | null = null
const dismissed = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function offerClientFor(quoteId: string, name: string): void {
  if (!clientNameKey(name) || dismissed.has(clientNameKey(name))) return
  offeredQuoteId = quoteId
  emit()
}

export function clearClientOffer(quoteId?: string): void {
  if (offeredQuoteId === null || (quoteId && offeredQuoteId !== quoteId)) return
  offeredQuoteId = null
  emit()
}

export function dismissClientOffer(quoteId: string, name: string): void {
  dismissed.add(clientNameKey(name))
  clearClientOffer(quoteId)
}

export function isClientOffered(quoteId: string | undefined): boolean {
  return !!quoteId && offeredQuoteId === quoteId
}

/** Só para testes. */
export function resetClientOffers(): void {
  offeredQuoteId = null
  dismissed.clear()
  emit()
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function useClientOffer(quoteId: string | undefined): boolean {
  return useSyncExternalStore(subscribe, () => isClientOffered(quoteId))
}
