import { clip, cleanErrors, scrubText, type ErrorEntry } from './scrub.ts'

export const KINDS = ['problema', 'ideia', 'outro'] as const
export type FeedbackKind = (typeof KINDS)[number]
export const PLATFORMS = ['windows', 'android', 'web'] as const
export const MAX_MESSAGE = 4000
/** Até 5 relatos por conta a cada 10 minutos. */
export const RATE_LIMIT = 5
export const RATE_WINDOW_MS = 10 * 60 * 1000

export interface FeedbackRow {
  owner_id: string
  kind: FeedbackKind
  message: string
  app_version: string | null
  platform: (typeof PLATFORMS)[number] | null
  screen: string | null
  user_agent: string | null
  errors: ErrorEntry[]
}

export interface FeedbackNotice {
  title: string
  message: string
  tags: string[]
}

export interface FeedbackDeps {
  /** Valida o JWT do cabeçalho Authorization e devolve o id da conta (ou null). */
  getUserId(authorization: string | null): Promise<string | null>
  countRecent(ownerId: string, sinceIso: string): Promise<number>
  insert(row: FeedbackRow): Promise<string>
  /** Aviso para o desenvolvedor (ntfy). Ausente quando o tópico não está configurado. */
  notify?: (n: FeedbackNotice) => Promise<void>
  now(): Date
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.trim() !== '' ? clip(scrubText(v.trim()), max) : null)

const KIND_LABEL: Record<FeedbackKind, string> = { problema: 'Problema', ideia: 'Ideia', outro: 'Mensagem' }

export function buildRow(ownerId: string, body: unknown): FeedbackRow | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'invalid-body' }
  const b = body as { kind?: unknown; message?: unknown; context?: unknown }
  if (typeof b.kind !== 'string' || !(KINDS as readonly string[]).includes(b.kind)) return { error: 'invalid-kind' }
  if (typeof b.message !== 'string' || b.message.trim() === '') return { error: 'message-required' }
  const ctx = (b.context && typeof b.context === 'object' ? b.context : {}) as Record<string, unknown>
  const platform = typeof ctx.platform === 'string' && (PLATFORMS as readonly string[]).includes(ctx.platform) ? (ctx.platform as FeedbackRow['platform']) : null
  return {
    owner_id: ownerId,
    kind: b.kind as FeedbackKind,
    // As palavras de quem escreveu vão como estão (só cortadas no limite); o resto é limpo.
    message: clip(b.message.trim(), MAX_MESSAGE),
    app_version: str(ctx.appVersion, 40),
    platform,
    screen: str(ctx.screen, 200),
    user_agent: str(ctx.userAgent, 300),
    errors: cleanErrors(ctx.errors),
  }
}

export function buildNotice(row: FeedbackRow, id: string): FeedbackNotice {
  const where = [row.app_version ? `v${row.app_version}` : null, row.platform, row.screen].filter(Boolean).join(' · ')
  const lastError = row.errors.at(-1)?.text
  const lines = [clip(scrubText(row.message), 300), where || null, lastError ? `Último erro: ${clip(lastError, 200)}` : null, `Tabela feedback, id ${id}`]
  return {
    title: `PrintHub: ${KIND_LABEL[row.kind].toLowerCase()} novo`,
    message: lines.filter(Boolean).join('\n'),
    tags: [row.kind === 'problema' ? 'bug' : row.kind === 'ideia' ? 'bulb' : 'speech_balloon'],
  }
}

export async function handleFeedback(req: Request, deps: FeedbackDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method-not-allowed' }, 405)

  const userId = await deps.getUserId(req.headers.get('authorization')).catch(() => null)
  if (!userId) return json({ error: 'unauthorized' }, 401)

  const body = await req.json().catch(() => null)
  const row = buildRow(userId, body)
  if ('error' in row) return json({ error: row.error }, 400)

  const since = new Date(deps.now().getTime() - RATE_WINDOW_MS).toISOString()
  if ((await deps.countRecent(userId, since)) >= RATE_LIMIT) return json({ error: 'rate-limited' }, 429)

  const id = await deps.insert(row)
  // O relato já está salvo: falha no aviso não volta como erro para quem mandou.
  if (deps.notify) await deps.notify(buildNotice(row, id)).catch(() => {})
  return json({ ok: true, id })
}
