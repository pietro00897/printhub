// Ação de um alerta de IA vinda dos botões do ntfy. Pura: toda E/S entra por `deps`.
export const ALERT_TTL_MS = 2 * 60 * 60 * 1000

export interface AlertRow {
  id: string
  ownerId: string
  printerId: string
  status: string
  createdAt: string
  actionTokenHash: string | null
}

export interface AlertPatch {
  status: string
  resolvedAt?: string
  resolvedBy?: string
  actionTokenHash: string | null
}

export interface AiActionDeps {
  findAlert(id: string): Promise<AlertRow | null>
  /** Atualiza só se o alerta ainda casar com `expect`. Retorna false se ninguém foi atualizado. */
  markAlert(id: string, patch: AlertPatch, expect: { status: string; actionTokenHash: string | null }): Promise<boolean>
  createPauseJob(ownerId: string, printerId: string): Promise<void>
  now(): Date
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function sha256hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function timingSafeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  const n = Math.max(x.length, y.length)
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })

export async function handleAiAction(req: Request, deps: AiActionDeps): Promise<Response> {
  if (req.method !== 'POST') return text('Método não permitido', 405)
  const body = (await req.json().catch(() => null)) as { alertId?: unknown; token?: unknown; action?: unknown } | null
  if (
    !body || typeof body.alertId !== 'string' || !UUID.test(body.alertId) ||
    typeof body.token !== 'string' || body.token.length === 0 || body.token.length > 256 ||
    (body.action !== 'pause' && body.action !== 'ignore')
  ) return text('Pedido inválido', 400)

  const alert = await deps.findAlert(body.alertId)
  if (!alert) return text('Não autorizado', 403)
  const now = deps.now()
  if (alert.status !== 'open' || !alert.actionTokenHash) return text('Este alerta já foi resolvido', 410)
  if (now.getTime() - new Date(alert.createdAt).getTime() > ALERT_TTL_MS) return text('Este alerta expirou', 410)
  if (!timingSafeEqual(await sha256hex(body.token), alert.actionTokenHash)) return text('Não autorizado', 403)

  const patch: AlertPatch = {
    status: body.action === 'pause' ? 'paused' : 'ignored',
    resolvedAt: now.toISOString(),
    resolvedBy: 'ntfy',
    actionTokenHash: null,
  }
  // Invalida o token no mesmo update: só uma chamada ganha a corrida.
  const won = await deps.markAlert(alert.id, patch, { status: 'open', actionTokenHash: alert.actionTokenHash })
  if (!won) return text('Este alerta já foi resolvido', 410)

  if (body.action === 'ignore') return text('Ok, ignorado', 200)
  try {
    await deps.createPauseJob(alert.ownerId, alert.printerId)
  } catch {
    // Devolve o alerta ao estado aberto para o usuário poder tentar de novo.
    await deps.markAlert(
      alert.id,
      { status: 'open', actionTokenHash: alert.actionTokenHash },
      { status: 'paused', actionTokenHash: null },
    ).catch(() => false)
    return text('Não consegui pausar agora', 500)
  }
  return text('Pausando…', 200)
}
