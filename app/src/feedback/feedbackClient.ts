import type { SupabaseClient } from '@supabase/supabase-js'
import { appPlatform, type AppPlatform } from '../platform/platform'
import { scrubText, type ErrorEntry } from '../../../shared/feedbackScrub'
import { recentErrors } from './errorLog'

export type FeedbackKind = 'problema' | 'ideia' | 'outro'

export interface FeedbackInput {
  kind: FeedbackKind
  message: string
  /** Mandar versão, aparelho, tela e últimos erros. */
  includeDetails: boolean
}

export interface FeedbackContext {
  appVersion: string
  platform: AppPlatform
  screen: string
  userAgent: string
  errors: ErrorEntry[]
}

/** `sent`: chegou. `queued`: sem internet, fica guardado aqui e vai quando a conexão voltar. */
export type SendResult = 'sent' | 'queued'

export type FunctionsClient = Pick<SupabaseClient, 'functions'>

interface Pending {
  userId: string
  body: unknown
}

const OUTBOX_KEY = 'printhub:feedbackOutbox'
const MAX_OUTBOX = 10

/** Só o caminho da tela (sem parâmetros), por exemplo `/orcamentos`. */
function currentScreen(): string {
  const hash = typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, '')
  return scrubText((hash.split('?')[0] || '/').slice(0, 200))
}

export function buildContext(): FeedbackContext {
  return {
    appVersion: __APP_VERSION__,
    platform: appPlatform(),
    screen: currentScreen(),
    userAgent: typeof navigator === 'undefined' ? '' : navigator.userAgent.slice(0, 300),
    errors: recentErrors(),
  }
}

function readOutbox(): Pending[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY)
    const list = raw ? (JSON.parse(raw) as Pending[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function writeOutbox(list: Pending[]) {
  try {
    if (list.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(list.slice(-MAX_OUTBOX)))
    else localStorage.removeItem(OUTBOX_KEY)
  } catch {
    // armazenamento indisponível: segue sem guardar
  }
}

export function pendingFeedbackCount(userId: string): number {
  return readOutbox().filter((p) => p.userId === userId).length
}

type Outcome = 'ok' | 'network' | 'rate-limited' | 'error'

async function invoke(client: FunctionsClient, body: unknown): Promise<Outcome> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'network'
  try {
    const { error } = await client.functions.invoke('feedback', { body: body as Record<string, unknown> })
    if (!error) return 'ok'
    const e = error as { name?: string; context?: { status?: number } }
    if (e.name === 'FunctionsFetchError') return 'network'
    if (e.context?.status === 429) return 'rate-limited'
    return 'error'
  } catch {
    return 'network'
  }
}

export async function sendFeedback(client: FunctionsClient, userId: string, input: FeedbackInput): Promise<SendResult> {
  const message = input.message.trim()
  if (!message) throw new Error('Escreva o que aconteceu.')
  const body = { kind: input.kind, message, context: input.includeDetails ? buildContext() : undefined }
  const outcome = await invoke(client, body)
  if (outcome === 'ok') return 'sent'
  if (outcome === 'network') {
    writeOutbox([...readOutbox(), { userId, body }])
    return 'queued'
  }
  if (outcome === 'rate-limited') throw new Error('Muitos envios seguidos. Tente de novo daqui a alguns minutos.')
  throw new Error('Não foi possível enviar agora. Tente de novo daqui a pouco.')
}

/** Manda o que ficou guardado sem internet. Só os relatos desta conta. */
export async function flushFeedbackOutbox(client: FunctionsClient, userId: string): Promise<number> {
  const all = readOutbox()
  const mine = all.filter((p) => p.userId === userId)
  if (!mine.length) return 0
  const keep = all.filter((p) => p.userId !== userId)
  let sent = 0
  for (const p of mine) {
    const outcome = await invoke(client, p.body)
    if (outcome === 'ok') sent++
    // erro do servidor (relato recusado): descarta para não ficar tentando para sempre
    else if (outcome !== 'error') keep.push(p)
  }
  writeOutbox(keep)
  return sent
}
