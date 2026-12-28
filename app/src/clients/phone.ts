// Telefone (WhatsApp) do cliente. Guardado como a pessoa digitou; normalizado só na hora de abrir a conversa.

/**
 * Número no formato do wa.me (só dígitos, com o código do país), ou null se não der para usar.
 * Sem código do país, assume Brasil (55): "(32) 99999-1234" → "5532999991234".
 * Aceita "+55 ...", "0 32 ..." (zero de longa distância) e internacionais com "+" ou "00".
 */
export function whatsappNumber(raw: string | undefined | null): string | null {
  const text = (raw ?? '').trim()
  if (!text) return null
  const intl = text.startsWith('+') || text.startsWith('00')
  let digits = text.replace(/\D/g, '')
  if (text.startsWith('00')) digits = digits.slice(2)
  if (intl) {
    if (digits.startsWith('55')) return brazil(digits.slice(2))
    // Outro país: o wa.me aceita de 8 a 15 dígitos com o código do país.
    return digits.length >= 8 && digits.length <= 15 ? digits : null
  }
  // "0 32 99999-1234": tira o zero de longa distância.
  if (digits.startsWith('0')) digits = digits.replace(/^0+/, '')
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) return brazil(digits.slice(2))
  return brazil(digits)
}

/** DDD (2 dígitos, não começa com 0) + fixo de 8 ou celular de 9 dígitos começando com 9. */
function brazil(local: string): string | null {
  if (!/^[1-9]\d\d{8,9}$/.test(local)) return null
  if (local.length === 11 && local[2] !== '9') return null
  return `55${local}`
}

/** Aviso para o campo: vazio = ok (é opcional). */
export function phoneProblem(raw: string | undefined | null): string | undefined {
  if (!(raw ?? '').trim()) return undefined
  return whatsappNumber(raw) ? undefined : 'Número incompleto. Use DDD e número, ex.: (32) 99999-1234.'
}
