import { beforeEach, expect, test, vi } from 'vitest'
import { completeAuthRedirect, NATIVE_REDIRECT, resetOauthForTest } from './oauth'

function client() {
  const exchangeCodeForSession = vi.fn().mockResolvedValue({ data: {}, error: null })
  return { c: { auth: { exchangeCodeForSession } } as never, exchangeCodeForSession }
}

beforeEach(() => resetOauthForTest())

test('troca o código do link de volta pela sessão, uma vez só', async () => {
  const { c, exchangeCodeForSession } = client()
  expect(await completeAuthRedirect(c, `${NATIVE_REDIRECT}?code=abc`)).toBe(true)
  expect(await completeAuthRedirect(c, `${NATIVE_REDIRECT}?code=abc`)).toBe(false)
  expect(exchangeCodeForSession).toHaveBeenCalledTimes(1)
  expect(exchangeCodeForSession).toHaveBeenCalledWith('abc')
})

test('ignora links de outros endereços', async () => {
  const { c, exchangeCodeForSession } = client()
  expect(await completeAuthRedirect(c, 'https://exemplo.com/?code=abc')).toBe(false)
  expect(exchangeCodeForSession).not.toHaveBeenCalled()
})

test('repassa o erro que o Google ou o Supabase devolveu', async () => {
  const { c } = client()
  await expect(completeAuthRedirect(c, `${NATIVE_REDIRECT}?error=access_denied&error_description=Cancelado`)).rejects.toThrow('Cancelado')
})
