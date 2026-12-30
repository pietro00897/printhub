// Limpeza do que vai junto num relato de problema. Canônico aqui; o app importa por shared/feedbackScrub.ts.
// Tira o que não precisa sair do aparelho: tokens, chaves, senhas, e-mails, telefones e o endereço do projeto Supabase.

const RULES: Array<[RegExp, string]> = [
  // JWT (sessão do Supabase, chaves anon/service)
  [/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, '[token]'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [removido]'],
  // parâmetros de URL com segredo (?code=, #access_token=, &apikey=...)
  [/([?&#])(access_token|refresh_token|provider_token|id_token|token|code|apikey|api_key|key|t)=[^&#\s"')]*/gi, '$1$2=[removido]'],
  // pares chave: valor / chave=valor com segredo
  [/\b(password|senha|secret|apikey|api_key|access_token|refresh_token|authorization|checkcode|check_code|serialnumber|serial_number)(["']?\s*[:=]\s*["']?)[^\s"',;}&]+/gi, '$1$2[removido]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[e-mail]'],
  [/https?:\/\/[a-z0-9-]+\.supabase\.(co|in)\b/gi, 'https://[projeto].supabase.co'],
  // telefones (WhatsApp de clientes): link do wa.me, internacional com + e o formato brasileiro com DDD
  [/wa\.me\/\d+/gi, 'wa.me/[telefone]'],
  [/\+\d[\d\s().-]{8,18}\d/g, '[telefone]'],
  [/(?<![\w])(?:55[\s.-]?)?\(?0?[1-9]\d\)?[\s.-]?9?\d{4}[\s.-]?\d{4}(?![\w])/g, '[telefone]'],
  // sequências longas que parecem segredo (hex/base64 com 32+ caracteres)
  [/\b[A-Za-z0-9_-]{32,}\b/g, '[removido]'],
]

export function scrubText(text: string): string {
  let out = text
  for (const [re, rep] of RULES) out = out.replace(re, rep)
  return out
}

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`
}

export interface ErrorEntry {
  at: string
  text: string
}

export const MAX_ERRORS = 20
export const MAX_ERROR_CHARS = 1000

export function cleanErrors(list: unknown): ErrorEntry[] {
  if (!Array.isArray(list)) return []
  const out: ErrorEntry[] = []
  for (const e of list) {
    if (!e || typeof e !== 'object') continue
    const { at, text } = e as { at?: unknown; text?: unknown }
    if (typeof text !== 'string' || text.trim() === '') continue
    out.push({ at: typeof at === 'string' ? clip(at, 40) : '', text: clip(scrubText(text), MAX_ERROR_CHARS) })
  }
  return out.slice(-MAX_ERRORS)
}
