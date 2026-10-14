import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { hasWebGL, resetWebGLCache } from './webgl'

beforeEach(() => resetWebGLCache())
afterEach(() => vi.restoreAllMocks())

test('memoiza o resultado e libera o contexto de sonda', () => {
  const lose = vi.fn()
  const getContext = vi.fn().mockReturnValue({ getExtension: () => ({ loseContext: lose }) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(getContext)
  expect(hasWebGL()).toBe(true)
  expect(hasWebGL()).toBe(true)
  expect(getContext).toHaveBeenCalledTimes(1)
  expect(lose).toHaveBeenCalledTimes(1)
})

test('sem WebGL devolve false (também memoizado)', () => {
  const getContext = vi.fn().mockReturnValue(null)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(getContext)
  expect(hasWebGL()).toBe(false)
  expect(hasWebGL()).toBe(false)
  expect(getContext).toHaveBeenCalledTimes(2) // webgl2 e webgl, só na primeira chamada
})
