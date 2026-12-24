import { expect, test } from 'vitest'
import {
  GENERIC_MSG, NETWORK_MSG, PERMISSION_MSG, RATE_LIMIT_MSG, SESSION_MSG, STORAGE_MSG, cloudError, friendlyError, isNetworkError, isPortuguese,
} from './friendlyError'

const err = (message: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(message), extra)
const named = (name: string, message = 'x') => Object.assign(new Error(message), { name })

test.each([
  new TypeError('Failed to fetch'),
  new TypeError('NetworkError when attempting to fetch resource.'),
  new TypeError('Load failed'),
  err('TypeError: Failed to fetch'),
  named('AuthRetryableFetchError', '{}'),
  named('FunctionsFetchError', 'Failed to send a request to the Edge Function'),
])('rede: %s', (e) => {
  expect(friendlyError(e)).toBe(NETWORK_MSG)
  expect(isNetworkError(e)).toBe(true)
})

test.each([
  err('JWT expired', { code: 'PGRST303' }),
  err('JWT expired'),
  named('AuthSessionMissingError', 'Auth session missing!'),
  err('Sem sessão ativa'),
  err('whatever', { code: 'session_not_found' }),
])('sessão: %s', (e) => expect(friendlyError(e)).toBe(SESSION_MSG))

test.each([
  err('new row violates row-level security policy for table "jobs"', { code: '42501' }),
  err('permission denied for table agents'),
  err('Forbidden', { status: 403 }),
])('permissão: %s', (e) => expect(friendlyError(e)).toBe(PERMISSION_MSG))

test('Storage: frase padrão ou a do chamador', () => {
  expect(friendlyError(named('StorageApiError', 'Bucket not found'))).toBe(STORAGE_MSG)
  expect(friendlyError(named('StorageUnknownError', 'oops'), { storage: 'PDF não foi.' })).toBe('PDF não foi.')
})

test.each([
  ['same_password', 'A nova senha precisa ser diferente da atual.'],
  ['weak_password', 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.'],
  ['reauthentication_needed', 'Por segurança, saia e entre de novo antes de trocar a senha.'],
  ['email_address_invalid', 'Esse e-mail não é válido. Confira e tente de novo.'],
  ['over_email_send_rate_limit', RATE_LIMIT_MSG],
])('código do Auth %s', (code, text) => {
  expect(friendlyError(err('Some English text', { code }))).toBe(text)
})

test('mensagens do Auth sem código também viram português', () => {
  expect(friendlyError(err('New password should be different from the old password.'))).toBe('A nova senha precisa ser diferente da atual.')
  expect(friendlyError(err('Too many requests', { status: 429 }))).toBe(RATE_LIMIT_MSG)
})

test('mantém o que já está em português', () => {
  expect(friendlyError(err('Orçamento sem cálculo.'))).toBe('Orçamento sem cálculo.')
  expect(friendlyError(err('Arquivo grande demais para fatiar pela nuvem (max 50 MB)'))).toBe('Arquivo grande demais para fatiar pela nuvem (max 50 MB)')
  expect(friendlyError('A impressora está ocupada.')).toBe('A impressora está ocupada.')
})

test('inglês desconhecido vira frase genérica (ou a do chamador)', () => {
  expect(friendlyError(err('Internal Server Error'))).toBe(GENERIC_MSG)
  expect(friendlyError(err('duplicate key value violates unique constraint'), { fallback: 'Não salvou.' })).toBe('Não salvou.')
  expect(friendlyError(null)).toBe(GENERIC_MSG)
  expect(friendlyError(42)).toBe(GENERIC_MSG)
})

test('isPortuguese', () => {
  expect(isPortuguese('Não deu')).toBe(true)
  expect(isPortuguese('Erro ao salvar')).toBe(true)
  expect(isPortuguese('Bad request')).toBe(false)
})

test('cloudError guarda nome, código e status', () => {
  const e = cloudError({ message: 'JWT expired', code: 'PGRST303', name: 'PostgrestError', status: 401 }) as Error & { code?: string; status?: number }
  expect(e).toBeInstanceOf(Error)
  expect(e.message).toBe('JWT expired')
  expect(e.name).toBe('PostgrestError')
  expect(e.code).toBe('PGRST303')
  expect(e.status).toBe(401)
  expect(cloudError(null, 'Não consegui gerar o link').message).toBe('Não consegui gerar o link')
  expect(friendlyError(cloudError({ message: 'Object not found', name: 'StorageApiError' }))).toBe(STORAGE_MSG)
})
