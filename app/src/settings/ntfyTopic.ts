export const DEFAULT_NTFY_SERVER = 'https://ntfy.sh'
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/** `printhub-` + 24 caracteres base32 minúsculos (5 bits cada, sem viés: 256 é múltiplo de 32). */
export function generateTopic(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return 'printhub-' + Array.from(bytes, (b) => BASE32[b & 31]).join('')
}

export const NTFY_SERVER_ERROR = 'Use um endereço completo, como https://ntfy.sh.'

/** Erro do campo "Servidor ntfy" ou undefined. Vazio vale (volta para o padrão). */
export function ntfyServerError(text: string): string | undefined {
  const t = text.trim()
  if (t === '') return undefined
  try {
    const url = new URL(t)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && url.hostname && !/\s/.test(t)) return undefined
  } catch { /* cai no erro abaixo */ }
  return NTFY_SERVER_ERROR
}
