import { assertEquals } from 'jsr:@std/assert@1'
import { type AiActionDeps, type AlertRow, handleAiAction, sha256hex, timingSafeEqual } from './action.ts'

const ID = '11111111-1111-4111-8111-111111111111'
const NOW = new Date('2026-10-17T12:00:00Z')

async function setup(over: Partial<AlertRow> = {}) {
  const alert: AlertRow = {
    id: ID, ownerId: 'owner-1', printerId: 'p1', fileName: 'cubo.gcode', status: 'open',
    createdAt: new Date(NOW.getTime() - 60_000).toISOString(),
    actionTokenHash: await sha256hex('segredo'), ...over,
  }
  const jobs: Array<[string, string, string | null]> = []
  const deps: AiActionDeps = {
    findAlert: (id) => Promise.resolve(id === alert.id ? { ...alert } : null),
    markAlert(_id, patch, expect) {
      if (alert.status !== expect.status || alert.actionTokenHash !== expect.actionTokenHash) return Promise.resolve(false)
      alert.status = patch.status
      alert.actionTokenHash = patch.actionTokenHash
      return Promise.resolve(true)
    },
    createPauseJob: (o, p, f) => { jobs.push([o, p, f]); return Promise.resolve() },
    now: () => NOW,
  }
  return { alert, jobs, deps }
}
const call = (deps: AiActionDeps, body: unknown) =>
  handleAiAction(new Request('http://x/ai-action', { method: 'POST', body: JSON.stringify(body) }), deps)

Deno.test('token certo + pause cria o job e marca paused', async () => {
  const { alert, jobs, deps } = await setup()
  const res = await call(deps, { alertId: ID, token: 'segredo', action: 'pause' })
  assertEquals(res.status, 200)
  assertEquals(await res.text(), 'Pausando…')
  assertEquals(jobs, [['owner-1', 'p1', 'cubo.gcode']])
  assertEquals(alert.status, 'paused')
  assertEquals(alert.actionTokenHash, null)
})

Deno.test('token certo + ignore marca ignored sem job', async () => {
  const { alert, jobs, deps } = await setup()
  const res = await call(deps, { alertId: ID, token: 'segredo', action: 'ignore' })
  assertEquals(res.status, 200)
  assertEquals(await res.text(), 'Ok, ignorado')
  assertEquals(jobs.length, 0)
  assertEquals(alert.status, 'ignored')
})

Deno.test('token errado -> 403 e nada muda', async () => {
  const { alert, jobs, deps } = await setup()
  const res = await call(deps, { alertId: ID, token: 'errado', action: 'pause' })
  assertEquals(res.status, 403)
  assertEquals(jobs.length, 0)
  assertEquals(alert.status, 'open')
})

Deno.test('alerta inexistente -> 403', async () => {
  const { deps } = await setup()
  const res = await call(deps, { alertId: '22222222-2222-4222-8222-222222222222', token: 'segredo', action: 'pause' })
  assertEquals(res.status, 403)
})

Deno.test('reuso do token (hash já apagado) -> 403, igual a alerta desconhecido', async () => {
  const { jobs, deps } = await setup()
  assertEquals((await call(deps, { alertId: ID, token: 'segredo', action: 'pause' })).status, 200)
  assertEquals((await call(deps, { alertId: ID, token: 'segredo', action: 'pause' })).status, 403)
  assertEquals(jobs.length, 1)
})

Deno.test('corrida: markAlert perde -> 410 sem job', async () => {
  const { jobs, deps } = await setup()
  deps.markAlert = () => Promise.resolve(false)
  assertEquals((await call(deps, { alertId: ID, token: 'segredo', action: 'pause' })).status, 410)
  assertEquals(jobs.length, 0)
})

Deno.test('alerta com mais de 2 h: token certo -> 410, errado -> 403', async () => {
  const { jobs, deps } = await setup({ createdAt: new Date(NOW.getTime() - 2 * 3600_000 - 1000).toISOString() })
  assertEquals((await call(deps, { alertId: ID, token: 'segredo', action: 'pause' })).status, 410)
  assertEquals((await call(deps, { alertId: ID, token: 'errado', action: 'pause' })).status, 403)
  assertEquals(jobs.length, 0)
})

Deno.test('alerta que não está open: token certo -> 410, errado -> 403', async () => {
  const { deps } = await setup({ status: 'auto_paused' })
  assertEquals((await call(deps, { alertId: ID, token: 'segredo', action: 'ignore' })).status, 410)
  assertEquals((await call(deps, { alertId: ID, token: 'errado', action: 'ignore' })).status, 403)
})

Deno.test('alerta fechado e desconhecido respondem igual (403) sem o token certo', async () => {
  const { deps } = await setup({ status: 'resolved', actionTokenHash: null })
  const closed = await call(deps, { alertId: ID, token: 'segredo', action: 'ignore' })
  const unknown = await call(deps, { alertId: '22222222-2222-4222-8222-222222222222', token: 'segredo', action: 'ignore' })
  assertEquals(closed.status, 403)
  assertEquals(await closed.text(), await unknown.text())
})

Deno.test('pause sem arquivo no alerta manda fileName nulo ao job', async () => {
  const { jobs, deps } = await setup({ fileName: null })
  assertEquals((await call(deps, { alertId: ID, token: 'segredo', action: 'pause' })).status, 200)
  assertEquals(jobs, [['owner-1', 'p1', null]])
})

Deno.test('corpo maior que 2 KB -> 413 (content-length e texto real)', async () => {
  const { alert, deps } = await setup()
  const big = JSON.stringify({ alertId: ID, token: 'x'.repeat(3000), action: 'pause' })
  const withHeader = new Request('http://x', { method: 'POST', body: big, headers: { 'content-length': String(big.length) } })
  assertEquals((await handleAiAction(withHeader, deps)).status, 413)
  // content-length ausente/mentiroso: vale o tamanho real do texto
  const lying = new Request('http://x', { method: 'POST', body: big, headers: { 'content-length': '10' } })
  assertEquals((await handleAiAction(lying, deps)).status, 413)
  assertEquals(alert.status, 'open')
})

Deno.test('falha ao criar o job reabre o alerta', async () => {
  const { alert, deps } = await setup()
  deps.createPauseJob = () => Promise.reject(new Error('db'))
  assertEquals((await call(deps, { alertId: ID, token: 'segredo', action: 'pause' })).status, 500)
  assertEquals(alert.status, 'open')
  assertEquals(alert.actionTokenHash, await sha256hex('segredo'))
})

Deno.test('body inválido -> 400', async () => {
  const { deps } = await setup()
  for (const b of [null, {}, { alertId: 'x', token: 't', action: 'pause' }, { alertId: ID, token: '', action: 'pause' },
    { alertId: ID, token: 't', action: 'apagar' }, { alertId: ID, token: 5, action: 'pause' }]) {
    assertEquals((await call(deps, b)).status, 400)
  }
  const res = await handleAiAction(new Request('http://x', { method: 'POST', body: 'não é json' }), deps)
  assertEquals(res.status, 400)
})

Deno.test('GET -> 405', async () => {
  const { deps } = await setup()
  assertEquals((await handleAiAction(new Request('http://x'), deps)).status, 405)
})

Deno.test('sha256hex e timingSafeEqual', async () => {
  assertEquals(await sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  assertEquals(timingSafeEqual('a', 'a'), true)
  assertEquals(timingSafeEqual('a', 'b'), false)
  assertEquals(timingSafeEqual('a', 'ab'), false)
})
