import { describe, expect, it } from 'vitest'
import { createCloud, type IdFs } from './cloud'
import type { AgentConfig } from './config'
import type { SessionStorage } from './session'
import { createFakeSupabase, type FakeOptions, type RecordedCall } from './testing/fakeSupabase'

const config: AgentConfig = {
  name: 'PC Casa A',
  locationId: 'loc-a',
  supabaseUrl: 'http://x',
  supabaseAnonKey: 'k',
  slicers: {},
  market: { amazon: true, shopee: true, browser: 'chromium' },
  printers: [],
  ai: { enabled: true, intervalS: 15, modelPath: null, modelUrl: 'u', modelSha256: 'h', threads: 2 },
  watchFolders: [],
}
const storage: SessionStorage = { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} }
const NOW = new Date('2026-10-14T12:00:00Z')

function setup(opts: FakeOptions = {}, savedId: string | null = null) {
  const fake = createFakeSupabase(opts)
  const written: Record<string, string> = {}
  const fs: IdFs = {
    readFile: async (p) => {
      if (savedId !== null && p === '/d/agent-id') return savedId
      if (written[p] !== undefined) return written[p]
      throw new Error('ENOENT')
    },
    writeFile: async (p, d) => {
      written[p] = d
    },
    mkdir: async () => {},
  }
  const cloud = createCloud(config, storage, {
    client: fake.client,
    agentIdPath: '/d/agent-id',
    fs,
    randomUUID: () => 'novo-uuid',
    now: () => NOW,
  })
  return { fake, cloud, written }
}

const op = (c: RecordedCall, name: string) => c.ops.find(([n]) => n === name)?.[1]

describe('agent id', () => {
  it('gera e persiste o id na primeira execução, e reaproveita depois', async () => {
    const { cloud, written, fake } = setup()
    expect(await cloud.upsertAgent({ platform: 'linux', version: '1', capabilities: [], presets: {} })).toBe('novo-uuid')
    expect(written['/d/agent-id']).toBe('novo-uuid')
    await cloud.presence()
    expect(op(fake.calls[1], 'eq')).toEqual(['id', 'novo-uuid'])
  })

  it('usa o id salvo', async () => {
    const { cloud } = setup({}, 'salvo-123\n')
    expect(await cloud.upsertAgent({ platform: 'linux', version: '1', capabilities: [], presets: {} })).toBe('salvo-123')
  })
})

describe('createCloud', () => {
  it('login e isLoggedIn', async () => {
    const { cloud, fake } = setup()
    await cloud.login('a@b.c', 'senha')
    expect(fake.calls[0]).toEqual({ target: 'auth', ops: [['signInWithPassword', [{ email: 'a@b.c', password: 'senha' }]]] })
    expect(await cloud.isLoggedIn()).toBe(true)
    expect(await setup({ userId: null }).cloud.isLoggedIn()).toBe(false)
  })

  it('login com erro vira mensagem em pt-BR', async () => {
    const { cloud } = setup({ signIn: () => ({ error: { message: 'Invalid login' } }) })
    await expect(cloud.login('a', 'b')).rejects.toThrow('Não consegui entrar: Invalid login')
  })

  it('updateAgentPrinters atualiza só a coluna printers do próprio agente; userId vem da sessão', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.updateAgentPrinters([{ printerId: 'p1' }])
    const c = fake.calls[0]
    expect(c.target).toBe('from:agents')
    expect(op(c, 'update')).toEqual([{ printers: [{ printerId: 'p1' }] }])
    expect(op(c, 'eq')).toEqual(['id', 'id1'])
    expect(typeof (await cloud.userId())).toBe('string')
  })

  it('upsertAgent faz upsert por id', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.upsertAgent({ platform: 'win32', version: '0.1.0', capabilities: ['slice:orca'], presets: { orca: {} } })
    const c = fake.calls[0]
    expect(c.target).toBe('from:agents')
    expect(op(c, 'upsert')).toEqual([
      {
        id: 'id1',
        name: 'PC Casa A',
        location_id: 'loc-a',
        platform: 'win32',
        version: '0.1.0',
        capabilities: ['slice:orca'],
        presets: { orca: {} },
        last_seen: NOW.toISOString(),
      },
      { onConflict: 'id' },
    ])
  })

  it('presence atualiza last_seen e devolve se o app pausou o agente', async () => {
    const { cloud, fake } = setup({ respond: () => ({ data: { paused: true } }) }, 'id1')
    expect(await cloud.presence()).toEqual({ paused: true })
    expect(op(fake.calls[0], 'update')).toEqual([{ last_seen: NOW.toISOString() }])
    expect(op(fake.calls[0], 'select')).toEqual(['paused'])
    expect(await setup({ respond: () => ({ data: { paused: false } }) }, 'id1').cloud.presence()).toEqual({ paused: false })
    expect(await setup({}, 'id1').cloud.presence()).toEqual({ paused: false })
  })

  it('fetchWatchFolders lê só a coluna da própria linha; null é null e erro lança', async () => {
    const { cloud, fake } = setup({ respond: () => ({ data: { watch_folders: [{ path: 'D:\\a', source: 'folder' }], watch_folders_updated_at: '2026-10-14T11:00:00Z' } }) }, 'id1')
    expect(await cloud.fetchWatchFolders()).toEqual({ watchFolders: [{ path: 'D:\\a', source: 'folder' }], updatedAt: '2026-10-14T11:00:00Z' })
    expect(fake.calls[0].target).toBe('from:agents')
    expect(op(fake.calls[0], 'select')).toEqual(['watch_folders, watch_folders_updated_at'])
    expect(op(fake.calls[0], 'eq')).toEqual(['id', 'id1'])
    expect(await setup({ respond: () => ({ data: { watch_folders: null } }) }, 'id1').cloud.fetchWatchFolders()).toEqual({ watchFolders: null, updatedAt: null })
    expect(await setup({}, 'id1').cloud.fetchWatchFolders()).toEqual({ watchFolders: null, updatedAt: null })
    await expect(setup({ respond: () => ({ error: { message: 'offline' } }) }, 'id1').cloud.fetchWatchFolders()).rejects.toThrow('Não consegui ler as pastas vigiadas')
  })

  it('publishWatchFoldersActive grava o ativo e a hora da aplicação na própria linha', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.publishWatchFoldersActive([{ path: 'D:\\a', status: 'ok' }])
    expect(fake.calls[0].target).toBe('from:agents')
    expect(op(fake.calls[0], 'update')).toEqual([{ watch_folders_active: [{ path: 'D:\\a', status: 'ok' }], watch_folders_applied_at: NOW.toISOString() }])
    expect(op(fake.calls[0], 'eq')).toEqual(['id', 'id1'])
    await expect(setup({ respond: () => ({ error: { message: 'x' } }) }, 'id1').cloud.publishWatchFoldersActive([])).rejects.toThrow('Não consegui publicar')
  })

  it('publishWatchFoldersActive nunca grava applied_at antes do updated_at lido (relógio do celular adiantado)', async () => {
    const ahead = new Date(NOW.getTime() + 5 * 60_000).toISOString()
    const { cloud, fake } = setup({}, 'id1')
    await cloud.publishWatchFoldersActive([], ahead)
    expect(op(fake.calls[0], 'update')).toEqual([{ watch_folders_active: [], watch_folders_applied_at: ahead }])
    const behind = new Date(NOW.getTime() - 60_000).toISOString()
    const b = setup({}, 'id1')
    await b.cloud.publishWatchFoldersActive([], behind)
    expect(op(b.fake.calls[0], 'update')).toEqual([{ watch_folders_active: [], watch_folders_applied_at: NOW.toISOString() }])
  })

  it('claim chama a rpc e devolve o job ou null', async () => {
    const job = { id: 'j1', kind: 'slice' }
    const { cloud, fake } = setup({ respond: () => ({ data: [job] }) }, 'id1')
    expect(await cloud.claim(['slice:orca'])).toEqual(job)
    expect(fake.calls[0].ops[0]).toEqual(['rpc', ['claim_job', { p_agent: 'id1', p_caps: ['slice:orca'] }]])
    expect(await setup({ respond: () => ({ data: [] }) }, 'id1').cloud.claim([])).toBeNull()
  })

  it('claim propaga erro', async () => {
    const { cloud } = setup({ respond: () => ({ error: { message: 'boom' } }) }, 'id1')
    await expect(cloud.claim([])).rejects.toThrow('Não consegui pegar um trabalho: boom')
  })

  it('heartbeat grava heartbeat_at e devolve o status', async () => {
    const { cloud, fake } = setup({ respond: () => ({ data: { status: 'cancelled' } }) }, 'id1')
    expect(await cloud.heartbeat('j1')).toBe('cancelled')
    const c = fake.calls[0]
    expect(c.target).toBe('from:jobs')
    expect(op(c, 'update')).toEqual([{ heartbeat_at: NOW.toISOString() }])
    expect(c.ops.filter(([n]) => n === 'eq').map(([, a]) => a)).toEqual([['id', 'j1'], ['agent_id', 'id1']])
    expect(op(c, 'select')).toEqual(['status'])
  })

  it('heartbeat sem linha (job não é mais deste agente) devolve "lost"', async () => {
    const { cloud } = setup({ respond: () => ({ data: null }) }, 'id1')
    expect(await cloud.heartbeat('j1')).toBe('lost')
  })

  it('release devolve para a fila só o job deste agente que ainda roda', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.release('j1')
    const c = fake.calls[0]
    expect(op(c, 'update')).toEqual([{ status: 'queued', agent_id: null, claimed_at: null, heartbeat_at: null }])
    expect(c.ops.filter(([n]) => n === 'eq').map(([, a]) => a)).toEqual([['id', 'j1'], ['agent_id', 'id1'], ['status', 'running']])
  })

  it('finish e fail só fecham jobs ainda em execução', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.finish('j1', { ok: 1 })
    await cloud.fail('j2', 'deu ruim')
    expect(op(fake.calls[0], 'update')).toEqual([{ status: 'done', result: { ok: 1 }, finished_at: NOW.toISOString() }])
    expect(fake.calls[0].ops.filter(([n]) => n === 'eq').map(([, a]) => a)).toEqual([['id', 'j1'], ['agent_id', 'id1'], ['status', 'running']])
    expect(op(fake.calls[1], 'update')).toEqual([{ status: 'failed', error: 'deu ruim', finished_at: NOW.toISOString() }])
    expect(fake.calls[1].ops.filter(([n]) => n === 'eq').map(([, a]) => a)).toEqual([['id', 'j2'], ['agent_id', 'id1'], ['status', 'running']])
  })

  it('finish propaga erro', async () => {
    const { cloud } = setup({ respond: () => ({ error: { message: 'x' } }) }, 'id1')
    await expect(cloud.finish('j', {})).rejects.toThrow('Não consegui concluir o trabalho: x')
  })

  it('requeueStale devolve o total', async () => {
    const { cloud, fake } = setup({ respond: () => ({ data: 3 }) })
    expect(await cloud.requeueStale()).toBe(3)
    expect(fake.calls[0].ops[0]).toEqual(['rpc', ['requeue_stale_jobs', undefined]])
  })

  it('download, upload e remove usam o bucket job-files', async () => {
    const { cloud, fake } = setup({
      respond: (c) => (op(c, 'download') ? { data: new Blob([new Uint8Array([1, 2, 3])]) } : {}),
    })
    expect([...(await cloud.download('u/j/a.stl'))]).toEqual([1, 2, 3])
    await cloud.upload('u/j/o.gcode.3mf', Buffer.from('x'), 'application/octet-stream')
    await cloud.removeFiles(['u/j/a.stl'])
    await cloud.removeFiles([])
    expect(fake.calls.map((c) => c.target)).toEqual(['storage:job-files', 'storage:job-files', 'storage:job-files'])
    expect(op(fake.calls[1], 'upload')).toEqual(['u/j/o.gcode.3mf', Buffer.from('x'), { contentType: 'application/octet-stream', upsert: true }])
    expect(op(fake.calls[2], 'remove')).toEqual([['u/j/a.stl']])
  })

  it('download com erro lança mensagem em pt-BR', async () => {
    const { cloud } = setup({ respond: () => ({ error: { message: 'Not found' } }) })
    await expect(cloud.download('u/x')).rejects.toThrow('Não consegui baixar u/x: Not found')
  })

  it('listOldOutputs devolve só arquivos mais velhos que N dias', async () => {
    const { cloud } = setup({
      respond: (c) => {
        const arg = op(c, 'list')?.[0]
        if (arg === 'user-1') return { data: [{ name: 'job-a' }, { name: 'job-b' }] }
        if (arg === 'user-1/job-a') return { data: [{ name: 'velho.gcode.3mf', created_at: '2026-10-01T00:00:00Z' }] }
        return { data: [{ name: 'novo.gcode.3mf', created_at: '2026-10-13T00:00:00Z' }] }
      },
    })
    expect(await cloud.listOldOutputs(7)).toEqual(['user-1/job-a/velho.gcode.3mf'])
  })

  it('listOldOutputs pagina as duas listagens (mais de 1000 itens)', async () => {
    const old = '2026-10-01T00:00:00Z'
    const folders = Array.from({ length: 1500 }, (_, i) => ({ name: `job-${i}` }))
    const files = Array.from({ length: 1200 }, (_, i) => ({ name: `f${i}.gcode.3mf`, created_at: old }))
    const lists: Array<[string, unknown]> = []
    const { cloud } = setup({
      respond: (c) => {
        const [dir, opts] = op(c, 'list') as [string, { limit: number; offset: number }]
        lists.push([dir, opts])
        const src = dir === 'user-1' ? folders : dir === 'user-1/job-1499' ? files : []
        return { data: src.slice(opts.offset, opts.offset + opts.limit) }
      },
    })
    const result = await cloud.listOldOutputs(7)
    expect(result).toHaveLength(1200)
    expect(result[1199]).toBe('user-1/job-1499/f1199.gcode.3mf')
    expect(lists.filter(([d]) => d === 'user-1').map(([, o]) => o)).toEqual([
      { limit: 1000, offset: 0 },
      { limit: 1000, offset: 1000 },
    ])
    expect(lists.filter(([d]) => d === 'user-1/job-1499')).toHaveLength(2)
  })

  it('onJobInserted assina INSERT em jobs e permite cancelar', () => {
    const { cloud, fake } = setup()
    const got: unknown[] = []
    const sub = cloud.onJobInserted((j) => got.push(j))
    const ch = fake.channels[0]
    expect(ch.calls[0][1][0]).toBe('postgres_changes')
    expect(ch.calls[0][1][1]).toEqual({ event: 'INSERT', schema: 'public', table: 'jobs' })
    expect(ch.calls[1][0]).toBe('subscribe')
    ch.handlers[0]({ new: { id: 'j9' } })
    expect(got).toEqual([{ id: 'j9' }])
    sub.unsubscribe()
    expect(fake.removed).toEqual(['agent-jobs'])
  })

  it('upsertPrinterStatus inclui agent_id e usa onConflict', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.upsertPrinterStatus({ printer_id: 'p1', state: 'idle' } as never)
    const c = fake.calls[0]
    expect(c.target).toBe('from:printer_status')
    expect(op(c, 'upsert')).toEqual([expect.objectContaining({ printer_id: 'p1', agent_id: 'id1' }), { onConflict: 'owner_id,printer_id' }])
  })

  it('insertHistory grava deducted=false', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.insertHistory({ printer_id: 'p1', file_name: 'a' } as never)
    expect(fake.calls[0].target).toBe('from:print_history')
    expect(op(fake.calls[0], 'insert')).toEqual([expect.objectContaining({ deducted: false })])
  })

  it('insertHistory grava external_id e progress', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.insertHistory({ printer_id: 'p1', file_name: 'a', external_id: '000122', progress: 0.43 } as never)
    expect(op(fake.calls[0], 'insert')).toEqual([expect.objectContaining({ external_id: '000122', progress: 0.43 })])
  })

  it('insertHistory: violação do índice único (23505) é duplicata já gravada, não erro', async () => {
    const { cloud } = setup({ respond: () => ({ error: { message: 'duplicate key', code: '23505' } as never }) }, 'id1')
    await expect(cloud.insertHistory({ printer_id: 'p1', file_name: 'a', external_id: '1' } as never)).resolves.toBeUndefined()
  })

  it('insertHistory: outros erros continuam lançando', async () => {
    const { cloud } = setup({ respond: () => ({ error: { message: 'boom', code: '42501' } as never }) }, 'id1')
    await expect(cloud.insertHistory({ printer_id: 'p1', file_name: 'a' } as never)).rejects.toThrow('boom')
  })

  it('uploadSnapshot grava <uid>/<printer>/latest.jpg no bucket cams', async () => {
    const { cloud, fake } = setup({}, 'id1')
    expect(await cloud.uploadSnapshot('p1', Buffer.from('x'))).toBe('user-1/p1/latest.jpg')
    expect(fake.calls[0].target).toBe('storage:cams')
    expect(op(fake.calls[0], 'upload')).toEqual(['user-1/p1/latest.jpg', expect.anything(), { contentType: 'image/jpeg', upsert: true }])
  })

  it('uploadSliced grava <uid>/<nome> no bucket sliced-files com upsert', async () => {
    const { cloud, fake } = setup({}, 'id1')
    expect(await cloud.uploadSliced('abc.3mf', Buffer.from('x'), 'application/octet-stream')).toBe('user-1/abc.3mf')
    expect(fake.calls[0].target).toBe('storage:sliced-files')
    expect(op(fake.calls[0], 'upload')).toEqual(['user-1/abc.3mf', expect.anything(), { contentType: 'application/octet-stream', upsert: true }])
  })

  it('insertSlicedFile grava com o agent_id e trata conflito de sha256 como já catalogado', async () => {
    const { cloud, fake } = setup({}, 'id1')
    expect(await cloud.insertSlicedFile({ sha256: 'a', file_name: 'x.3mf' } as never)).toBe(true)
    expect(fake.calls[0].target).toBe('from:sliced_files')
    expect(op(fake.calls[0], 'insert')).toEqual([expect.objectContaining({ sha256: 'a', agent_id: 'id1' })])
    const dup = setup({ respond: () => ({ error: { message: 'duplicate key', code: '23505' } as never }) }, 'id1')
    expect(await dup.cloud.insertSlicedFile({ sha256: 'a' } as never)).toBe(false)
    const bad = setup({ respond: () => ({ error: { message: 'boom' } }) }, 'id1')
    await expect(bad.cloud.insertSlicedFile({ sha256: 'a' } as never)).rejects.toThrow('Não consegui registrar o fatiado')
  })

  it('broadcast e onBroadcast usam canal privado', async () => {
    const { cloud, fake } = setup({}, 'id1')
    const got: unknown[] = []
    const sub = cloud.onBroadcast('printer:p1', 'viewing', (p) => got.push(p))
    fake.channels[0].handlers[0]({ payload: { a: 1 } } as never)
    expect(got).toEqual([{ a: 1 }])
    await cloud.broadcast('printer:p1', 'frame', { x: 1 })
    expect(fake.channels).toHaveLength(1)
    expect(fake.channels[0].calls.some(([n]) => n === 'send')).toBe(true)
    expect(fake.channels[0].calls[0]).toEqual(['options', [{ config: { private: true } }]])
    sub.unsubscribe()
    expect(fake.removed).toEqual(['printer:p1'])
  })

  it('fetchRecords lê o kind sem os apagados', async () => {
    const { cloud, fake } = setup({ respond: () => ({ data: [{ id: 'p1', data: { name: 'A' } }] }) }, 'id1')
    expect(await cloud.fetchRecords('printers')).toEqual([{ id: 'p1', data: { name: 'A' } }])
    const c = fake.calls[0]
    expect(c.target).toBe('from:records')
    expect(c.ops.filter(([n]) => n === 'eq').map(([, a]) => a)).toEqual([['kind', 'printers'], ['deleted', false]])
  })

  it('uploadAlertSnapshot grava alerts/<id>.jpg no bucket cams', async () => {
    const { cloud, fake } = setup({}, 'id1')
    expect(await cloud.uploadAlertSnapshot('p1', 'al1', Buffer.from('x'))).toBe('user-1/p1/alerts/al1.jpg')
    expect(fake.calls[0].target).toBe('storage:cams')
  })

  it('insertAlert, getAlertStatus e updateAlert (condicional e invalidando o token)', async () => {
    const { cloud, fake } = setup({ respond: (c) => (c.ops.some(([n]) => n === 'maybeSingle') ? { data: { status: 'ignored' } } : {}) }, 'id1')
    await cloud.insertAlert({ id: 'al1', printer_id: 'p1', score: 0.5, snapshot_path: null, file_name: 'a.gcode', action_token_hash: 'h' })
    expect(fake.calls[0].target).toBe('from:ai_alerts')
    expect(op(fake.calls[0], 'insert')).toEqual([{ id: 'al1', printer_id: 'p1', score: 0.5, snapshot_path: null, file_name: 'a.gcode', action_token_hash: 'h' }])
    expect(await cloud.getAlertStatus('al1')).toBe('ignored')
    await cloud.updateAlert('al1', { status: 'auto_paused', resolved_by: 'agent' }, ['open'])
    const u = fake.calls[2]
    expect(op(u, 'update')).toEqual([{ status: 'auto_paused', resolved_by: 'agent', resolved_at: NOW.toISOString(), action_token_hash: null }])
    expect(op(u, 'eq')).toEqual(['id', 'al1'])
    expect(op(u, 'in')).toEqual(['status', ['open']])
  })

  it('updateAlert para open (reabrir) limpa resolved_by e resolved_at', async () => {
    const { cloud, fake } = setup({}, 'id1')
    await cloud.updateAlert('al1', { status: 'open', resolved_by: 'agent' }, ['paused'])
    expect(op(fake.calls[0], 'update')).toEqual([{ status: 'open', resolved_by: null, resolved_at: null, action_token_hash: null }])
    expect(op(fake.calls[0], 'in')).toEqual(['status', ['paused']])
  })

  it('listOpenAlerts filtra por impressora e status open', async () => {
    const { cloud, fake } = setup({ respond: () => ({ data: [{ id: 'al1', created_at: '2026-10-14T10:00:00Z' }] }) }, 'id1')
    expect(await cloud.listOpenAlerts('p1')).toEqual([{ id: 'al1', created_at: '2026-10-14T10:00:00Z' }])
    expect(fake.calls[0].ops.filter(([n]) => n === 'eq').map(([, a]) => a)).toEqual([['printer_id', 'p1'], ['status', 'open']])
  })
})
