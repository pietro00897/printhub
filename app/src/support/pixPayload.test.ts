import { expect, test } from 'vitest'
import { crc16, pixPayload } from './pixPayload'

test('CRC16 do BR Code confere com o valor de referência', () => {
  // valor de conferência do CRC-16/CCITT-FALSE para "123456789"
  expect(crc16('123456789')).toBe('29B1')
})

test('monta o Pix copia e cola com a chave, sem valor e com CRC no fim', () => {
  const key = '123e4567-e89b-12d3-a456-426614174000'
  const code = pixPayload(key)
  expect(code.startsWith('000201')).toBe(true)
  expect(code).toContain(`0136${key}`)
  expect(code).toContain('0014br.gov.bcb.pix')
  expect(code).toContain('5303986')
  expect(code).toContain('5802BR')
  expect(code).toContain('5908PrintHub')
  expect(code).toContain('6006BRASIL')
  expect(code).toMatch(/6304[0-9A-F]{4}$/)
  expect(crc16(code.slice(0, -4))).toBe(code.slice(-4))
})

test('nome e cidade perdem acento e ficam no tamanho do padrão', () => {
  const code = pixPayload('chave', 'Impressões São João Nepomuceno Ltda', 'São João Nepomuceno')
  expect(code).toContain('5925Impressoes Sao Joao Nepom')
  expect(code).toContain('6015Sao Joao Nepomu')
})
