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
