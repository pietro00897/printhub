import type { AiAlert } from '../domain/types'

/** Alerta `open` mais velho que isto é órfão (o agente caiu, a impressora acabou): não conta em selos nem banners. */
export const ALERT_STALE_MS = 2 * 60 * 60_000

export function isStaleOpenAlert(alert: Pick<AiAlert, 'status' | 'createdAt'>, now: number = Date.now()): boolean {
  return alert.status === 'open' && now - Date.parse(alert.createdAt) > ALERT_STALE_MS
}
