import { isNativeApp } from '../app/oauth'
import { pixPayload } from './pixPayload'

/**
 * Lembrete de apoio por Pix. Aparece só no site (o app das lojas não pede doação), só com uma chave
 * configurada e só a cada {@link EVERY} orçamentos diferentes enviados (WhatsApp ou PDF).
 */
export const EVERY = 5
const KEY = 'printhub:apoio'
const MAX_IDS = 60

type Saved = { ids: string[]; count: number; muted: boolean }

export function pixKey(): string {
  return (import.meta.env.VITE_PIX_KEY ?? '').trim()
}

/** Pix copia e cola da chave configurada (vazio sem chave). */
export function pixCode(): string {
  const key = pixKey()
  if (!key) return ''
  return pixPayload(key, import.meta.env.VITE_PIX_NAME || undefined, import.meta.env.VITE_PIX_CITY || undefined)
}

export function supportEnabled(): boolean {
  return pixKey() !== '' && !isNativeApp()
}

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null
    return {
      ids: Array.isArray(raw?.ids) ? raw.ids.filter((x): x is string => typeof x === 'string') : [],
      count: typeof raw?.count === 'number' && raw.count >= 0 ? raw.count : 0,
      muted: raw?.muted === true,
    }
  } catch {
    return { ids: [], count: 0, muted: false }
  }
}

function store(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // armazenamento indisponível: o lembrete só não conta
  }
}

// O aviso fica guardado fora das telas: depois de enviar, a tela do orçamento é recriada.
let visible = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function subscribeSupport(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export const supportVisible = () => visible

/** Conta um orçamento enviado. Reenviar o mesmo não conta de novo. */
export function recordQuoteShared(quoteId: string): void {
  if (!supportEnabled()) return
  const s = load()
  if (s.ids.includes(quoteId)) return
  s.ids = [...s.ids, quoteId].slice(-MAX_IDS)
  s.count += 1
  store(s)
  if (!s.muted && s.count % EVERY === 0) {
    visible = true
    emit()
  }
}

/** "Agora não": some até os próximos 5. */
export function dismissSupport(): void {
  visible = false
  emit()
}

/** "Não mostrar mais": nunca mais aparece neste aparelho. */
export function muteSupport(): void {
  store({ ...load(), muted: true })
  dismissSupport()
}

export function resetSupportForTest(): void {
  visible = false
  listeners.clear()
  try {
    localStorage.removeItem(KEY)
  } catch {
    // nada
  }
}
