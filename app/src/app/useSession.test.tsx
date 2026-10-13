import type { SupabaseClient } from '@supabase/supabase-js'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { useSession } from './useSession'

type AuthCb = (event: string, session: unknown) => void

function fakeClient(getSession: () => Promise<unknown>) {
  let cb: AuthCb = () => {}
  const client = {
    auth: {
      getSession: vi.fn(getSession),
      onAuthStateChange: (c: AuthCb) => {
        cb = c
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
    },
  }
  return { client: client as unknown as SupabaseClient, getSession: client.auth.getSession, emit: (e: string, s: unknown) => cb(e, s) }
}

const real = { user: { id: 'u1', email: 'a@b.c' } }
const setOnline = (v: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v)

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('useSession', () => {
  test('online com sessão: devolve e guarda lastUser', async () => {
    setOnline(true)
    const { client } = fakeClient(() => Promise.resolve({ data: { session: real } }))
    const { result } = renderHook(() => useSession(client))
    await waitFor(() => expect(result.current).toBe(real))
    expect(JSON.parse(localStorage.getItem('printhub:lastUser')!)).toEqual({ id: 'u1', email: 'a@b.c' })
  })

  test('offline, sessão nula e lastUser guardado: sessão offline', async () => {
    setOnline(false)
    localStorage.setItem('printhub:lastUser', JSON.stringify({ id: 'u1', email: 'a@b.c' }))
    const { client } = fakeClient(() => Promise.resolve({ data: { session: null } }))
    const { result } = renderHook(() => useSession(client))
    await waitFor(() => expect(result.current?.user.id).toBe('u1'))
  })

  test('offline sem lastUser: null', async () => {
    setOnline(false)
    const { client } = fakeClient(() => Promise.resolve({ data: { session: null } }))
    const { result } = renderHook(() => useSession(client))
    await waitFor(() => expect(result.current).toBeNull())
  })

  test('getSession rejeitado offline com lastUser: sessão offline', async () => {
    setOnline(false)
    localStorage.setItem('printhub:lastUser', JSON.stringify({ id: 'u1', email: 'a@b.c' }))
    const { client } = fakeClient(() => Promise.reject(new Error('net')))
    const { result } = renderHook(() => useSession(client))
    await waitFor(() => expect(result.current?.user.id).toBe('u1'))
  })

  test('SIGNED_OUT limpa lastUser', async () => {
    setOnline(true)
    const { client, emit } = fakeClient(() => Promise.resolve({ data: { session: real } }))
    const { result } = renderHook(() => useSession(client))
    await waitFor(() => expect(result.current).toBe(real))
    act(() => emit('SIGNED_OUT', null))
    expect(localStorage.getItem('printhub:lastUser')).toBeNull()
    expect(result.current).toBeNull()
  })

  test('voltar online chama getSession de novo e troca a sessão offline pela real', async () => {
    setOnline(false)
    localStorage.setItem('printhub:lastUser', JSON.stringify({ id: 'u1', email: 'a@b.c' }))
    let calls = 0
    const { client, getSession } = fakeClient(() =>
      Promise.resolve({ data: { session: ++calls === 1 ? null : real } }),
    )
    const { result } = renderHook(() => useSession(client))
    await waitFor(() => expect(result.current?.user.id).toBe('u1'))
    setOnline(true)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() => expect(result.current).toBe(real))
    expect(getSession).toHaveBeenCalledTimes(2)
  })

  test('INITIAL_SESSION nulo offline não derruba a sessão offline', async () => {
    setOnline(false)
    localStorage.setItem('printhub:lastUser', JSON.stringify({ id: 'u1', email: 'a@b.c' }))
    const { client, emit } = fakeClient(() => Promise.resolve({ data: { session: null } }))
    const { result } = renderHook(() => useSession(client))
    await waitFor(() => expect(result.current?.user.id).toBe('u1'))
    act(() => emit('INITIAL_SESSION', null))
    expect(result.current?.user.id).toBe('u1')
  })
})
