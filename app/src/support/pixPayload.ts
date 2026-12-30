/**
 * "Pix copia e cola" (BR Code estático do Banco Central) a partir de uma chave Pix, sem valor fixo:
 * quem apoia escolhe quanto. O nome e a cidade vão no código, mas o banco mostra o titular real na
 * hora de pagar; por isso o padrão é neutro e não expõe dado pessoal.
 */
function field(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`
}

/** Tira acento e o que o padrão não aceita, e corta no tamanho máximo. */
function clean(text: string, max: number): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 .-]/g, '')
    .trim()
    .slice(0, max)
}

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), como pede o BR Code. */
export function crc16(text: string): string {
  let crc = 0xffff
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

export function pixPayload(key: string, name = 'PrintHub', city = 'BRASIL'): string {
  const account = field('00', 'br.gov.bcb.pix') + field('01', key.trim())
  const body =
    field('00', '01') +
    field('26', account) +
    field('52', '0000') +
    field('53', '986') +
    field('58', 'BR') +
    field('59', clean(name, 25) || 'PrintHub') +
    field('60', clean(city, 15) || 'BRASIL') +
    field('62', field('05', '***')) +
    '6304'
  return body + crc16(body)
}
