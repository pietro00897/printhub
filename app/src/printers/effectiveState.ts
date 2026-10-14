import type { PrinterState, PrinterStatus } from '../domain/types'

/** O agente atualiza o status pelo menos a cada 60 s; passou de 2,5 min sem notícia, a leitura é velha. */
export const STALE_AFTER_MS = 150_000

/** Estado a mostrar: `offline` quando não há status ou o último `updatedAt` está velho demais. */
export function effectiveState(status: PrinterStatus | undefined, now: number): PrinterState {
  if (!status) return 'offline'
  const at = Date.parse(status.updatedAt)
  if (Number.isFinite(at) && now - at > STALE_AFTER_MS) return 'offline'
  return status.state
}
