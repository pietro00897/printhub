/** Mesma validade de duas horas já estabelecida para ações dos alertas. */
export const ALERT_TTL_MS = 2 * 60 * 60 * 1000
export const MAX_AUTO_PAUSE_MIN = ALERT_TTL_MS / 60_000

export function validAutoPauseMin(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_AUTO_PAUSE_MIN
}

export interface PrinterAiPolicy {
  enabled: boolean
  sensitivity: 'baixa' | 'media' | 'alta'
  autoPauseMin: number
}

/** Padrões de monitoramento não concedem autorização física implícita. */
export function normalizePrinterAi(value: unknown): PrinterAiPolicy {
  const ai = typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
  return {
    enabled: typeof ai.enabled === 'boolean' ? ai.enabled : true,
    sensitivity: ai.sensitivity === 'baixa' || ai.sensitivity === 'alta' ? ai.sensitivity : 'media',
    autoPauseMin: typeof ai.enabled === 'boolean' && validAutoPauseMin(ai.autoPauseMin) ? ai.autoPauseMin : 0,
  }
}
