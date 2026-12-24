// Um só tradutor de erros para a tela: nada de mensagem crua em inglês chegando à pessoa.
// Ordem: casos conhecidos (rede, sessão, permissão, Storage, códigos do Supabase Auth),
// depois mantém o que já está em português (mensagens nossas) e, por fim, uma frase genérica.

export const NETWORK_MSG = 'Sem conexão com o servidor. Confira a internet e tente de novo.'
export const SESSION_MSG = 'Sua sessão expirou. Entre de novo.'
export const PERMISSION_MSG = 'Sem permissão para fazer isso. Saia e entre de novo; se continuar, avise pelo botão de reportar problema.'
export const STORAGE_MSG = 'Não foi possível enviar ou baixar o arquivo agora. Tente de novo em instantes.'
export const RATE_LIMIT_MSG = 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.'
export const GENERIC_MSG = 'Algo deu errado. Tente de novo em instantes.'

const AUTH_CODES: Record<string, string> = {
  same_password: 'A nova senha precisa ser diferente da atual.',
  weak_password: 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.',
  reauthentication_needed: 'Por segurança, saia e entre de novo antes de trocar a senha.',
  reauthentication_not_valid: 'Por segurança, saia e entre de novo antes de trocar a senha.',
  email_address_invalid: 'Esse e-mail não é válido. Confira e tente de novo.',
  email_address_not_authorized: 'Esse e-mail não pode receber mensagens deste servidor.',
  over_email_send_rate_limit: RATE_LIMIT_MSG,
  over_request_rate_limit: RATE_LIMIT_MSG,
  session_not_found: SESSION_MSG,
  session_expired: SESSION_MSG,
  refresh_token_not_found: SESSION_MSG,
  refresh_token_already_used: SESSION_MSG,
  bad_jwt: SESSION_MSG,
  no_authorization: SESSION_MSG,
  user_not_found: SESSION_MSG,
}

const NETWORK_NAMES = /^(AuthRetryableFetchError|FunctionsFetchError|FunctionsRelayError)$/
const NETWORK_RE = /failed to fetch|networkerror|network ?error|load failed|network request failed|fetch failed|failed to send a request|err_internet_disconnected|err_network|timed? ?out|econnrefused|econnreset|enotfound/i
const SESSION_RE = /jwt expired|invalid jwt|jwt.*(malformed|invalid)|auth session missing|session.*(missing|expired|not found)|refresh token|not authenticated|sem sessão ativa/i
const SESSION_CODES = /^(PGRST30[0-3]|401)$/
const PERMISSION_RE = /row-level security|row level security|permission denied|insufficient privilege|not authorized|unauthorized|forbidden/i
const PERMISSION_CODES = /^42501$/

// Letras acentuadas ou palavras comuns do português: a mensagem já é nossa (ou já foi traduzida).
const PT_ACCENTS = /[áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ]/
const PT_WORDS = /\b(nao|sem|de|da|das|dos|para|pelo|pela|ao|aos|uma|um|foi|ainda|arquivo|erro|impressora|agente|tente|nenhum|nenhuma|seu|sua|conexao|servidor|senha|conta|falha|falhou|consegui)\b/i

/** A mensagem já está em português? (heurística: acentos ou palavras típicas). */
export function isPortuguese(text: string): boolean {
  return PT_ACCENTS.test(text) || PT_WORDS.test(text)
}

interface ErrLike {
  message?: unknown
  name?: unknown
  code?: unknown
  status?: unknown
  error_code?: unknown
}

function parts(e: unknown): { msg: string; name: string; code: string; status: number | null } {
  if (typeof e === 'string') return { msg: e, name: '', code: '', status: null }
  if (!e || typeof e !== 'object') return { msg: '', name: '', code: '', status: null }
  const o = e as ErrLike
  const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
  return {
    msg: str(o.message),
    name: str(o.name),
    code: str(o.code) || str(o.error_code),
    status: typeof o.status === 'number' ? o.status : null,
  }
}

export interface FriendlyOptions {
  /** Frase para erro desconhecido em inglês (ex.: "Não foi possível trocar a senha."). */
  fallback?: string
  /** Frase para erro do Storage (ex.: falha ao enviar o PDF). */
  storage?: string
}

/** Falha de rede (sem internet, servidor fora do ar, função que não respondeu)? */
export function isNetworkError(e: unknown): boolean {
  const { msg, name } = parts(e)
  return NETWORK_NAMES.test(name) || NETWORK_RE.test(msg)
}

/** Traduz qualquer erro (Error, erro do Supabase, string) numa frase em português para a tela. */
export function friendlyError(e: unknown, opts: FriendlyOptions = {}): string {
  const { msg, name, code, status } = parts(e)
  const all = `${name} ${code} ${msg}`

  if (isNetworkError(e)) return NETWORK_MSG
  if (code && AUTH_CODES[code]) return AUTH_CODES[code]
  if (SESSION_CODES.test(code) || SESSION_RE.test(all) || name === 'AuthSessionMissingError') return SESSION_MSG
  if (PERMISSION_CODES.test(code) || PERMISSION_RE.test(msg) || status === 403) return PERMISSION_MSG
  if (status === 429 || /rate limit|too many requests/i.test(msg)) return RATE_LIMIT_MSG
  if (name.startsWith('Storage')) return opts.storage ?? STORAGE_MSG
  if (/should be different from the old password/i.test(msg)) return AUTH_CODES.same_password
  if (/password should|password is too weak/i.test(msg)) return AUTH_CODES.weak_password

  if (msg && isPortuguese(msg)) return msg
  return opts.fallback ?? GENERIC_MSG
}

/** Erro do Supabase como Error, sem perder nome, código e status (o tradutor usa os três). */
export function cloudError(err: { message?: string; name?: string; code?: string; status?: number } | null | undefined, fallback = 'Erro desconhecido'): Error {
  const out = new Error(err?.message || fallback)
  if (err?.name && err.name !== 'Error') out.name = err.name
  return Object.assign(out, {
    ...(err?.code !== undefined ? { code: err.code } : {}),
    ...(typeof err?.status === 'number' ? { status: err.status } : {}),
  })
}
