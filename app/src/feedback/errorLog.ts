import { clip, MAX_ERROR_CHARS, MAX_ERRORS, scrubText, type ErrorEntry } from '../../../shared/feedbackScrub'

// Últimos erros do app, só na memória deste aparelho. Vão junto num relato de problema
// apenas se a pessoa deixar marcado "Mandar detalhes técnicos", e já sem tokens nem e-mails.
const buffer: ErrorEntry[] = []

function describe(value: unknown): string {
  if (value instanceof Error) {
    const stack = (value.stack ?? '').split('\n').slice(1, 4).map((l) => l.trim()).join(' | ')
    return stack ? `${value.name}: ${value.message} (${stack})` : `${value.name}: ${value.message}`
  }
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

export function recordError(...values: unknown[]): void {
  const text = values.map(describe).join(' ').trim()
  if (!text) return
  buffer.push({ at: new Date().toISOString(), text: clip(scrubText(text), MAX_ERROR_CHARS) })
  if (buffer.length > MAX_ERRORS) buffer.splice(0, buffer.length - MAX_ERRORS)
}

export function recentErrors(): ErrorEntry[] {
  return buffer.slice()
}

export function clearErrorLog(): void {
  buffer.length = 0
}

let installed = false

/** Liga a captura uma vez, no início do app: erros soltos, promessas rejeitadas e console.error. */
export function installErrorCapture(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', (e) => recordError(e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => recordError(e.reason))
  const original = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    recordError(...args)
    original(...args)
  }
}
