import type { Logger } from '../log'

export interface NtfyAction {
  label: string
  url: string
  /** Corpo do POST (JSON). */
  body: string
}

export interface NotifyOptions {
  server: string
  topic: string
  title: string
  message: string
  priority?: 'default' | 'high' | 'urgent'
  image?: Buffer
  actions?: NtfyAction[]
}

export interface NtfyDeps {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  log?: Pick<Logger, 'warn'>
}

export interface Ntfy {
  /** Tenta 3 vezes com backoff (1 s, 2 s) e lança se todas falharem. */
  notify(opts: NotifyOptions): Promise<void>
}

const ATTEMPTS = 3
const TIMEOUT_MS = 15_000
const PRIORITY = { default: '3', high: '4', urgent: 'urgent' } as const

/** Cabeçalhos HTTP só levam ASCII: o resto vai em RFC 2047 (o ntfy decodifica). */
export function encodeHeader(v: string): string {
  return /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`
}

function quote(v: string, always: boolean): string {
  if (!always && !/[,;'"\s]/.test(v)) return v
  const q = !v.includes("'") ? "'" : !v.includes('"') ? '"' : null
  if (!q) throw new Error('Valor de action do ntfy com aspas dos dois tipos.')
  return `${q}${v}${q}`
}

/** `http, <label>, <url>, method=POST, body='<json>', clear=true; ...` */
export function actionsHeader(actions: NtfyAction[]): string {
  return actions
    .map((a) => ['http', quote(a.label, false), quote(a.url, false), 'method=POST', `body=${quote(a.body, true)}`, 'clear=true'].join(', '))
    .join('; ')
}

export function createNtfy(deps: NtfyDeps = {}): Ntfy {
  const doFetch = deps.fetch ?? fetch
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)))

  return {
    async notify(o) {
      const headers: Record<string, string> = {
        Title: encodeHeader(o.title),
        Priority: PRIORITY[o.priority ?? 'default'],
        Tags: 'warning',
      }
      if (o.image) {
        headers.Message = encodeHeader(o.message)
        headers.Filename = 'alerta.jpg'
      }
      if (o.actions && o.actions.length > 0) headers.Actions = encodeHeader(actionsHeader(o.actions))
      const url = `${o.server.replace(/\/+$/, '')}/${encodeURIComponent(o.topic)}`
      const body = o.image ? new Uint8Array(o.image) : o.message

      let last = 'falha desconhecida'
      for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        try {
          // nunca loga a URL, os headers (Actions leva o token) nem o corpo
          const res = await doFetch(url, { method: 'POST', headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) })
          if (res.ok) return
          last = `HTTP ${res.status}`
        } catch {
          last = 'sem rede'
        }
        if (attempt < ATTEMPTS) await sleep(1000 * attempt)
      }
      deps.log?.warn(`ntfy: não consegui enviar a notificação (${last}).`)
      throw new Error(`Não consegui enviar a notificação pelo ntfy (${last}).`)
    },
  }
}
