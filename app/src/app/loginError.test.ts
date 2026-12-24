import { expect, test } from 'vitest'
import { loginErrorMessage } from './loginError'

const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra)

test('casos conhecidos continuam', () => {
  expect(loginErrorMessage(err('Invalid login credentials', { code: 'invalid_credentials' }))).toMatch(/^E-mail ou senha incorretos/)
  expect(loginErrorMessage(new TypeError('Failed to fetch'))).toBe('Sem conexão com o servidor. Confira a internet e tente de novo.')
})

test('fallback usa o tradutor comum: nada de inglês cru', () => {
  expect(loginErrorMessage(err('Unable to validate email address: invalid format', { code: 'email_address_invalid' }))).toBe('Esse e-mail não é válido. Confira e tente de novo.')
  expect(loginErrorMessage(err('Database error saving new user'))).toBe('Não foi possível entrar agora. Tente de novo em instantes.')
  expect(loginErrorMessage(null)).toBe('Não foi possível entrar agora. Tente de novo em instantes.')
})
