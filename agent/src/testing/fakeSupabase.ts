import type { SupabaseClient } from '@supabase/supabase-js'

export type FakeResult = { data?: unknown; error?: { message: string } | null }
export type Op = [name: string, args: unknown[]]
export interface RecordedCall {
  /** `from:<tabela>`, `rpc:<nome>` ou `storage:<bucket>`. */
  target: string
  ops: Op[]
}

export interface FakeChannel {
  name: string
  calls: Op[]
  handlers: Array<(payload: { new: unknown }) => void>
}

export interface FakeSupabase {
  client: SupabaseClient
  calls: RecordedCall[]
  channels: FakeChannel[]
  removed: string[]
}

export interface FakeOptions {
  respond?: (call: RecordedCall) => FakeResult
  userId?: string | null
  signIn?: () => FakeResult
}

/** Cliente supabase-js falso e encadeável: grava as chamadas e responde pelo `respond`. */
export function createFakeSupabase(options: FakeOptions = {}): FakeSupabase {
  const respond = options.respond ?? (() => ({ data: null, error: null }))
  const calls: RecordedCall[] = []
  const channels: FakeChannel[] = []
  const removed: string[] = []

  function builder(target: string, first?: Op): unknown {
    const call: RecordedCall = { target, ops: first ? [first] : [] }
    calls.push(call)
    const proxy: unknown = new Proxy(() => {}, {
      get(_t, prop: string) {
        if (prop === 'then') {
          return (resolve: (v: FakeResult) => unknown) => resolve({ data: null, error: null, ...respond(call) })
        }
        return (...args: unknown[]) => {
          call.ops.push([prop, args])
          return proxy
        }
      },
    })
    return proxy
  }

  const userId = options.userId === undefined ? 'user-1' : options.userId
  const client = {
    from: (table: string) => builder(`from:${table}`),
    rpc: (name: string, args?: unknown) => builder(`rpc:${name}`, ['rpc', [name, args]]),
    storage: { from: (bucket: string) => builder(`storage:${bucket}`) },
    auth: {
      signInWithPassword: async (creds: unknown) => {
        calls.push({ target: 'auth', ops: [['signInWithPassword', [creds]]] })
        const extra = options.signIn?.()
        return { data: {}, error: null, ...extra }
      },
      getSession: async () => ({
        data: { session: userId ? { user: { id: userId } } : null },
        error: null,
      }),
    },
    channel: (name: string, opts?: unknown) => {
      const ch: FakeChannel = { name, calls: [], handlers: [] }
      if (opts) ch.calls.push(['options', [opts]])
      channels.push(ch)
      const api = {
        name,
        on: (...args: unknown[]) => {
          ch.calls.push(['on', args])
          ch.handlers.push(args[2] as (p: { new: unknown }) => void)
          return api
        },
        send: async (msg: unknown) => {
          ch.calls.push(['send', [msg]])
          return 'ok'
        },
        subscribe: () => {
          ch.calls.push(['subscribe', []])
          return api
        },
      }
      return api
    },
    removeChannel: async (ch: unknown) => {
      removed.push((ch as { name: string }).name)
      return 'ok'
    },
  }
  return { client: client as unknown as SupabaseClient, calls, channels, removed }
}
