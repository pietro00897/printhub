import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DRAFT_TTL_MS, claimDrafts, clearAllDrafts, flushDraft, getDraft, removeDraft, resetDraftsForTest, setDraft } from './drafts'

beforeEach(() => {
  vi.useFakeTimers()
  resetDraftsForTest()
})
afterEach(() => vi.useRealTimers())

test('guarda e devolve o rascunho na mesma sessão, sem marcar como recuperado', () => {
  setDraft('k', '{"a":1}')
  expect(getDraft('k')).toEqual({ json: '{"a":1}', recovered: false })
})

test('depois de reabrir o app (memória vazia) volta do armazenamento como recuperado', () => {
  setDraft('k', '{"a":1}')
  flushDraft('k')
  resetDraftsForTest({ keepStorage: true })
  expect(getDraft('k')).toEqual({ json: '{"a":1}', recovered: true })
})

test('a gravação no armazenamento é adiada, mas flush grava na hora', () => {
  setDraft('k', '1')
  expect(localStorage.getItem('printhub:draft:k')).toBeNull()
  flushDraft('k')
  expect(localStorage.getItem('printhub:draft:k')).not.toBeNull()
})

test('descartar apaga memória, armazenamento e a gravação pendente', () => {
  setDraft('k', '1')
  removeDraft('k')
  vi.advanceTimersByTime(5000)
  flushDraft('k')
  expect(getDraft('k')).toBeNull()
  expect(localStorage.getItem('printhub:draft:k')).toBeNull()
})

test('versão diferente invalida o rascunho', () => {
  setDraft('k', '1', 'v1')
  expect(getDraft('k', 'v2')).toBeNull()
  expect(getDraft('k', 'v2')).toBeNull()
})

test('rascunho velho (além da validade) é ignorado e apagado', () => {
  setDraft('k', '1')
  flushDraft('k')
  resetDraftsForTest({ keepStorage: true })
  vi.setSystemTime(Date.now() + DRAFT_TTL_MS + 1000)
  expect(getDraft('k')).toBeNull()
  expect(localStorage.getItem('printhub:draft:k')).toBeNull()
})

test('armazenamento corrompido não derruba', () => {
  localStorage.setItem('printhub:draft:k', '{nao-json')
  expect(getDraft('k')).toBeNull()
})

test('logout apaga todos os rascunhos', () => {
  setDraft('a', '1')
  flushDraft('a')
  clearAllDrafts()
  expect(getDraft('a')).toBeNull()
  expect(localStorage.getItem('printhub:draft:a')).toBeNull()
})

test('outro usuário no mesmo aparelho não vê o rascunho do anterior', () => {
  claimDrafts('A')
  setDraft('a', '1')
  flushDraft('a')
  claimDrafts('A')
  expect(getDraft('a')).not.toBeNull()
  claimDrafts('B')
  expect(getDraft('a')).toBeNull()
})

test('sem espaço no armazenamento não sobra a versão antiga', () => {
  setDraft('a', 'velho')
  flushDraft('a')
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError')
  })
  setDraft('a', 'novo')
  flushDraft('a')
  spy.mockRestore()
  resetDraftsForTest({ keepStorage: true })
  expect(getDraft('a')).toBeNull()
})
