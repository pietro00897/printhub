import { describe, expect, it, vi } from 'vitest'
import { actionsHeader, createNtfy, encodeHeader } from './ntfy'

const ok = { ok: true, status: 200 } as Response
const base = { server: 'https://ntfy.sh/', topic: 'printhub-abc', title: 'Possível falha na Ender', message: 'Score 0,52 · a.gcode', priority: 'urgent' as const }

describe('ntfy', () => {
  it('encodeHeader: ASCII passa; o resto vai em RFC 2047', () => {
    expect(encodeHeader('Hello')).toBe('Hello')
    const enc = encodeHeader('Está')
    expect(enc).toMatch(/^=\?UTF-8\?B\?.+\?=$/)
    expect(Buffer.from(enc.slice(10, -2), 'base64').toString('utf8')).toBe('Está')
  })

  it('actionsHeader: http com method, body JSON entre aspas e clear', () => {
    const body = JSON.stringify({ alertId: 'a1', token: 'T-k_n', action: 'pause' })
    expect(actionsHeader([{ label: 'Pausar agora', url: 'https://x.supabase.co/functions/v1/ai-action', body }])).toBe(
      `http, 'Pausar agora', https://x.supabase.co/functions/v1/ai-action, method=POST, body='${body}', clear=true`,
    )
    const two = actionsHeader([
      { label: 'A', url: 'u', body: '{}' },
      { label: 'B', url: 'u', body: '{}' },
    ])
    expect(two.split('; ')).toHaveLength(2)
  })

  it('publica a foto com os headers da spec', async () => {
    const fetch = vi.fn(async () => ok)
    const image = Buffer.from([0xff, 0xd8, 1, 2])
    await createNtfy({ fetch: fetch as never }).notify({
      ...base,
      image,
      actions: [{ label: 'Pausar agora', url: 'https://f/ai-action', body: '{"a":1}' }],
    })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://ntfy.sh/printhub-abc')
    expect(init.method).toBe('POST')
    expect(Buffer.from(init.body as Uint8Array)).toEqual(image)
    const h = init.headers as Record<string, string>
    expect(Object.keys(h).sort()).toEqual(['Actions', 'Filename', 'Message', 'Priority', 'Tags', 'Title'])
    expect(h.Priority).toBe('urgent')
    expect(h.Tags).toBe('warning')
    expect(h.Filename).toBe('alerta.jpg')
    expect(h.Actions).toBe(`http, 'Pausar agora', https://f/ai-action, method=POST, body='{"a":1}', clear=true`)
    expect(h.Title).toBe(encodeHeader(base.title))
    expect(h.Message).toBe(encodeHeader(base.message))
  })

  it('sem foto, a mensagem vai no corpo', async () => {
    const fetch = vi.fn(async () => ok)
    await createNtfy({ fetch: fetch as never }).notify({ ...base, priority: 'high' })
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.body).toBe(base.message)
    expect((init.headers as Record<string, string>).Priority).toBe('4')
  })

  it('tenta 3 vezes com backoff e depois lança, sem expor token nem URL no log', async () => {
    const fetch = vi.fn(async () => ({ ok: false, status: 503 }) as Response)
    const sleep = vi.fn(async () => {})
    const warn = vi.fn()
    const token = 'SEGREDO-TOKEN'
    await expect(
      createNtfy({ fetch: fetch as never, sleep, log: { warn } }).notify({
        ...base,
        actions: [{ label: 'x', url: 'https://f', body: `{"token":"${token}"}` }],
      }),
    ).rejects.toThrow(/ntfy/)
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls).toEqual([[1000], [2000]])
    const logged = JSON.stringify(warn.mock.calls)
    expect(logged).not.toContain(token)
    expect(logged).not.toContain('printhub-abc')
  })

  it('recupera numa segunda tentativa após erro de rede', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('ECONNRESET token=SEGREDO')).mockResolvedValueOnce(ok)
    await createNtfy({ fetch: fetch as never, sleep: async () => {} }).notify(base)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
