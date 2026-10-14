export const DEFAULT_NTFY_SERVER = 'https://ntfy.sh'
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/** `printhub-` + 24 caracteres base32 minúsculos (5 bits cada, sem viés: 256 é múltiplo de 32). */
export function generateTopic(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return 'printhub-' + Array.from(bytes, (b) => BASE32[b & 31]).join('')
}
