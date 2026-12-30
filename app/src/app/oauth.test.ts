import { beforeEach, expect, test, vi } from 'vitest'
import { completeAuthRedirect, NATIVE_REDIRECT, resetOauthForTest, showAppleSignIn, signInWithApple } from './oauth'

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

test('Entrar com a Apple no navegador usa o provedor apple e volta para esta página', async () => {
  const signInWithOAuth = vi.fn().mockResolvedValue({ data: {}, error: null })
  await signInWithApple({ auth: { signInWithOAuth } } as never)
  expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'apple', options: { redirectTo: `${window.location.origin}${window.location.pathname}` } })
})

test('na versão web o botão da Apple não aparece (precisaria da conta paga da Apple)', () => {
  expect(showAppleSignIn()).toBe(false)
})
