import type { PrinterProfile, SalesChannel } from '../domain/types'

/** Impressora e canal do último orçamento salvo: o orçamento novo começa com eles. Só ids, nada pessoal. */
export const LAST_QUOTE_DEFAULTS_KEY = 'printhub:lastQuoteDefaults'

interface LastDefaults {
  printerId?: string
  channelId?: string
}

function read(): LastDefaults {
  try {
    const raw = globalThis.localStorage?.getItem(LAST_QUOTE_DEFAULTS_KEY)
    const v: unknown = raw ? JSON.parse(raw) : null
    if (!v || typeof v !== 'object') return {}
    const { printerId, channelId } = v as Record<string, unknown>
    return { ...(typeof printerId === 'string' && { printerId }), ...(typeof channelId === 'string' && { channelId }) }
  } catch {
    return {}
  }
}

export function rememberQuoteDefaults(d: LastDefaults): void {
  try {
    const next = read()
    if (d.printerId) next.printerId = d.printerId
    if (d.channelId) next.channelId = d.channelId
    globalThis.localStorage?.setItem(LAST_QUOTE_DEFAULTS_KEY, JSON.stringify(next))
  } catch {
    // sem armazenamento (modo privado cheio etc.): só perde a lembrança
  }
}

/** A última usada, se ainda existe; senão a primeira da lista (que já vem em ordem de nome). */
export function defaultPrinterId(printers: PrinterProfile[]): string {
  const last = read().printerId
  return (printers.find((p) => p.id === last) ?? printers[0])?.id ?? ''
}

/** O último usado, se ainda existe; sem histórico, o de venda direta (sem comissão nem taxa); senão o primeiro. */
export function defaultChannelId(channels: SalesChannel[]): string {
  const last = read().channelId
  const found =
    channels.find((c) => c.id === last) ??
    channels.find((c) => c.commissionPct === 0 && c.fixedFeeCents === 0) ??
    channels[0]
  return found?.id ?? ''
}
