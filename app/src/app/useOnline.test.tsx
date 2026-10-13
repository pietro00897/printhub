import { act, renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useOnline } from './useOnline'

test('acompanha eventos online/offline', () => {
  const { result } = renderHook(() => useOnline())
  act(() => { window.dispatchEvent(new Event('offline')) })
  expect(result.current).toBe(false)
  act(() => { window.dispatchEvent(new Event('online')) })
  expect(result.current).toBe(true)
})
