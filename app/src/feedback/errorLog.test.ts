import { beforeEach, expect, test } from 'vitest'
import { clearErrorLog, recentErrors, recordError } from './errorLog'

beforeEach(() => clearErrorLog())

test('guarda só os 20 últimos erros', () => {
  for (let i = 0; i < 25; i++) recordError(`erro ${i}`)
  const list = recentErrors()
  expect(list).toHaveLength(20)
  expect(list[0].text).toBe('erro 5')
})

test('tira tokens e e-mails antes de guardar', () => {
  recordError('falha', { url: 'https://abc.supabase.co/auth?access_token=xyz', who: 'bia@exemplo.com' })
  const text = recentErrors()[0].text
  expect(text).not.toContain('xyz')
  expect(text).not.toContain('bia@exemplo.com')
  expect(text).not.toContain('abc.supabase.co')
})

test('tira telefones de clientes (link do WhatsApp e números com DDD) antes de guardar', () => {
  recordError('falhou abrir https://wa.me/5532999991234?text=oi', 'tel (32) 99999-1234, +55 32 3333-4444, 32999991234')
  const text = recentErrors()[0].text
  expect(text).not.toMatch(/9999|3333|4444/)
  expect(text).toContain('wa.me/[telefone]')
})

test('não confunde data, hora e tempo de impressão com telefone', () => {
  recordError('em 2026-12-28T12:39:10 levou 4h20 e 1735400000000 ms')
  expect(recentErrors()[0].text).toBe('em 2026-12-28T12:39:10 levou 4h20 e 1735400000000 ms')
})
