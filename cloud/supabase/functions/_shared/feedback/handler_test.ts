import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1'
import { type FeedbackDeps, type FeedbackNotice, type FeedbackRow, buildRow, handleFeedback, RATE_LIMIT } from './handler.ts'
import { cleanErrors, scrubText } from './scrub.ts'

const NOW = new Date('2026-12-24T12:00:00Z')

function setup(over: Partial<FeedbackDeps> = {}) {
  const rows: FeedbackRow[] = []
  const notices: FeedbackNotice[] = []
  const deps: FeedbackDeps = {
    getUserId: (h) => Promise.resolve(h === 'Bearer ok' ? 'user-1' : null),
    countRecent: () => Promise.resolve(0),
    insert: (r) => {
      rows.push(r)
      return Promise.resolve('fb-1')
    },
    notify: (n) => {
      notices.push(n)
      return Promise.resolve()
    },
    now: () => NOW,
    ...over,
  }
  return { deps, rows, notices }
}

const post = (body: unknown, auth = 'Bearer ok') =>
  new Request('http://x/feedback', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) })

Deno.test('grava o relato da própria conta e avisa', async () => {
  const { deps, rows, notices } = setup()
  const res = await handleFeedback(post({ kind: 'problema', message: 'O PDF não abre', context: { appVersion: '0.5.0', platform: 'android', screen: '/orcamentos', errors: [{ at: 'x', text: 'TypeError: boom' }] } }), deps)
  assertEquals(res.status, 200)
  assertEquals(rows.length, 1)
  assertEquals(rows[0].owner_id, 'user-1')
  assertEquals(rows[0].platform, 'android')
  assertEquals(notices.length, 1)
  assertStringIncludes(notices[0].message, 'O PDF não abre')
  assertStringIncludes(notices[0].message, 'TypeError: boom')
})

Deno.test('sem login não grava', async () => {
  const { deps, rows } = setup()
  const res = await handleFeedback(post({ kind: 'problema', message: 'x' }, 'Bearer outro'), deps)
  assertEquals(res.status, 401)
  assertEquals(rows.length, 0)
})

Deno.test('recusa tipo inválido e mensagem vazia', async () => {
  const { deps } = setup()
  assertEquals((await handleFeedback(post({ kind: 'spam', message: 'x' }), deps)).status, 400)
  assertEquals((await handleFeedback(post({ kind: 'ideia', message: '   ' }), deps)).status, 400)
})

Deno.test('limite por conta', async () => {
  const { deps, rows } = setup({ countRecent: () => Promise.resolve(RATE_LIMIT) })
  const res = await handleFeedback(post({ kind: 'ideia', message: 'x' }), deps)
  assertEquals(res.status, 429)
  assertEquals(rows.length, 0)
})

Deno.test('falha no ntfy não perde o relato', async () => {
  const { deps, rows } = setup({ notify: () => Promise.reject(new Error('ntfy fora')) })
  const res = await handleFeedback(post({ kind: 'outro', message: 'oi' }), deps)
  assertEquals(res.status, 200)
  assertEquals(rows.length, 1)
})

Deno.test('o contexto automático sai sem segredos', () => {
  const row = buildRow('u', {
    kind: 'problema',
    message: 'm',
    context: {
      platform: 'linux',
      screen: '/config?code=abc123',
      errors: [{ at: 't', text: 'falhou para joao@exemplo.com com Bearer abc.def.ghi em https://xyzabc.supabase.co/rest?apikey=segredo' }],
    },
  })
  if ('error' in row) throw new Error(row.error)
  assertEquals(row.platform, null)
  assertEquals(row.screen, '/config?code=[removido]')
  const text = row.errors[0].text
  assertEquals(text.includes('joao@exemplo.com'), false)
  assertEquals(text.includes('abc.def.ghi'), false)
  assertEquals(text.includes('segredo'), false)
  assertEquals(text.includes('xyzabc'), false)
})

Deno.test('scrubText tira JWT, senha e sequências longas', () => {
  assertEquals(scrubText('token eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl'), 'token [token]')
  assertEquals(scrubText('senha: 1234abcd'), 'senha: [removido]')
  assertEquals(scrubText('k=0123456789abcdef0123456789abcdef'), 'k=[removido]')
  assertEquals(scrubText('Erro ao salvar orçamento'), 'Erro ao salvar orçamento')
})

Deno.test('cleanErrors fica com os 20 últimos e ignora lixo', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ at: String(i), text: `erro ${i}` }))
  const out = cleanErrors([...many, null, { text: 5 }])
  assertEquals(out.length, 20)
  assertEquals(out[0].text, 'erro 10')
  assertEquals(cleanErrors('x'), [])
})
