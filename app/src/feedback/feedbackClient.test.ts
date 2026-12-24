import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { clearErrorLog, recordError } from './errorLog'
import { buildContext, flushFeedbackOutbox, pendingFeedbackCount, sendFeedback, type FunctionsClient } from './feedbackClient'

function client(result: { error: unknown } | Error) {
  const invoke = vi.fn(async () => {
    if (result instanceof Error) throw result
    return { data: null, error: result.error }
  })
  return { c: { functions: { invoke } } as unknown as FunctionsClient, invoke }
}

beforeEach(() => {
  localStorage.clear()
  clearErrorLog()
  window.location.hash = '#/orcamento/abc?code=segredo'
})
afterEach(() => {
  vi.restoreAllMocks()
})

test('envia tipo, mensagem e detalhes técnicos limpos', async () => {
  recordError(new Error('falhou para ana@exemplo.com'))
  const { c, invoke } = client({ error: null })
  expect(await sendFeedback(c, 'u1', { kind: 'problema', message: '  O PDF não abre ', includeDetails: true })).toBe('sent')
  const body = (invoke.mock.calls[0] as unknown as [string, { body: { kind: string; message: string; context: ReturnType<typeof buildContext> } }])[1].body
  expect(body.kind).toBe('problema')
  expect(body.message).toBe('O PDF não abre')
  expect(body.context.screen).toBe('/orcamento/abc')
  expect(body.context.platform).toBe('web')
  expect(body.context.appVersion).toMatch(/^\d+\.\d+\.\d+/)
  expect(body.context.errors[0].text).toContain('[e-mail]')
  expect(body.context.errors[0].text).not.toContain('ana@exemplo.com')
})

test('sem "detalhes técnicos" vai só a mensagem', async () => {
  const { c, invoke } = client({ error: null })
  await sendFeedback(c, 'u1', { kind: 'ideia', message: 'Modo escuro no PDF', includeDetails: false })
  const body = (invoke.mock.calls[0] as unknown as [string, { body: { context?: unknown } }])[1].body
  expect(body.context).toBeUndefined()
})

test('sem internet guarda e manda depois, só para a mesma conta', async () => {
  const offline = client({ error: { name: 'FunctionsFetchError' } })
  expect(await sendFeedback(offline.c, 'u1', { kind: 'problema', message: 'x', includeDetails: false })).toBe('queued')
  expect(pendingFeedbackCount('u1')).toBe(1)

  const other = client({ error: null })
  expect(await flushFeedbackOutbox(other.c, 'u2')).toBe(0)
  expect(other.invoke).not.toHaveBeenCalled()

  const online = client({ error: null })
  expect(await flushFeedbackOutbox(online.c, 'u1')).toBe(1)
  expect(pendingFeedbackCount('u1')).toBe(0)
})

test('limite do servidor vira mensagem clara', async () => {
  const { c } = client({ error: { name: 'FunctionsHttpError', context: { status: 429 } } })
  await expect(sendFeedback(c, 'u1', { kind: 'problema', message: 'x', includeDetails: false })).rejects.toThrow('Muitos envios seguidos')
})

test('mensagem vazia não sai do aparelho', async () => {
  const { c, invoke } = client({ error: null })
  await expect(sendFeedback(c, 'u1', { kind: 'problema', message: '   ', includeDetails: true })).rejects.toThrow('Escreva o que aconteceu')
  expect(invoke).not.toHaveBeenCalled()
})
