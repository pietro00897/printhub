import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
  const state = { result: { data: null as unknown, error: null as { message: string } | null }, onChange: null as ((p: { new: unknown }) => void) | null }
  const chain: Record<string, ReturnType<typeof vi.fn>> = {}
  const mk = () => ({ ...chain, then: (r: never, j: never) => Promise.resolve(state.result).then(r, j) })
  for (const m of ['select', 'insert', 'update', 'eq', 'in', 'single', 'maybeSingle']) chain[m] = vi.fn(mk)
  const channel = { on: vi.fn((_t: string, _f: unknown, cb: (p: { new: unknown }) => void) => { state.onChange = cb; return channel }), subscribe: vi.fn(() => channel) }
  const upload = vi.fn(async () => ({ error: null as { message: string } | null }))
  const createSignedUrl = vi.fn(async () => ({ data: { signedUrl: 'https://signed' } as { signedUrl: string } | null, error: null as { message: string } | null }))
  return {
    state, chain, channel, upload, createSignedUrl,
    from: vi.fn(() => chain),
    removeChannel: vi.fn(),
    getSession: vi.fn(async () => ({ data: { session: { user: { id: 'u1' } } } })),
    storageFrom: vi.fn(() => ({ upload, createSignedUrl })),
  }
})
vi.mock('../cloud/supabase', () => ({
  supabase: {
    from: h.from,
    channel: vi.fn(() => h.channel),
    removeChannel: h.removeChannel,
    auth: { getSession: h.getSession },
    storage: { from: h.storageFrom },
  },
}))

import { cancelJob, createMarketJob, createSliceJob, createSliceSetJob, downloadUrl, getJob, storageExt, uploadJobFile, watchJob } from './jobsClient'

const row = (patch: Record<string, unknown> = {}) => ({
  id: 'j1', kind: 'slice', status: 'queued', requires: 'slice:orca', payload: {}, result: null, error: null, agent_id: null,
  attempts: 0, created_at: 'c', claimed_at: null, heartbeat_at: null, finished_at: null, ...patch,
})

beforeEach(() => {
  vi.clearAllMocks()
  h.state.result = { data: row(), error: null }
  h.state.onChange = null
})
afterEach(() => vi.useRealTimers())

test('createSliceJob sobe o arquivo em <uid>/<jobId>/input.<ext> e insere o job', async () => {
  const file = new File(['solid'], 'peca.stl')
  const job = await createSliceJob(file, { slicer: 'orca', machine: 'M', process: 'P', filaments: ['F'], plate: 0 })
  const [path] = h.upload.mock.calls[0] as unknown as [string]
  expect(path).toMatch(/^u1\/[0-9a-f-]{36}\/input\.stl$/)
  expect(h.storageFrom).toHaveBeenCalledWith('job-files')
  const inserted = h.chain.insert.mock.calls[0][0]
  expect(path.split('/')[1]).toBe(inserted.id)
  expect(inserted).toMatchObject({ kind: 'slice', requires: 'slice:orca', payload: { inputPath: path, fileName: 'peca.stl', machine: 'M' } })
  expect(job.id).toBe('j1')
  expect(job.status).toBe('queued')
})

test('createSliceJob: chave ASCII segura, nome real no payload', async () => {
  await createSliceJob(new File(['x'], 'Peça ção (1).STL'), { slicer: 'orca', machine: 'M', process: 'P', filaments: [], plate: 0 })
  const [path] = h.upload.mock.calls[0] as unknown as [string]
  expect(path).toMatch(/^u1\/[0-9a-f-]{36}\/input\.stl$/)
  expect(h.chain.insert.mock.calls[0][0].payload).toMatchObject({ fileName: 'Peça ção (1).STL', inputPath: path })
})

test('storageExt sanitiza a extensão e usa bin por padrão', () => {
  expect(storageExt('a.3mf')).toBe('3mf')
  expect(storageExt('modelo')).toBe('bin')
  expect(storageExt('x.')).toBe('bin')
  expect(storageExt('x.s/t\\l')).toBe('stl')
  expect(storageExt('x.çãõ')).toBe('bin')
})

test('createSliceJob recusa arquivo acima de 50 MB sem subir nada', async () => {
  const big = new File(['x'], 'grande.stl')
  Object.defineProperty(big, 'size', { value: 51 * 1024 * 1024 })
  await expect(createSliceJob(big, { slicer: 'orca', machine: 'M', process: 'P', filaments: [], plate: 0 }))
    .rejects.toThrow('Arquivo grande demais para fatiar pela nuvem (máx. 50 MB)')
  expect(h.upload).not.toHaveBeenCalled()
})

test('createSliceJob propaga erro de upload e não insere', async () => {
  h.upload.mockResolvedValueOnce({ error: { message: 'cota' } })
  await expect(createSliceJob(new File(['x'], 'a.stl'), { slicer: 'orca', machine: 'M', process: 'P', filaments: [], plate: 0 })).rejects.toThrow('cota')
  expect(h.chain.insert).not.toHaveBeenCalled()
})

test('createMarketJob exige a capacidade market:<fonte>', async () => {
  await createMarketJob('amazon', 'suporte fone')
  expect(h.chain.insert).toHaveBeenCalledWith({ kind: 'market', requires: 'market:amazon', payload: { source: 'amazon', keywords: 'suporte fone' } })
})

test('cancelJob marca cancelled apenas se queued/running', async () => {
  await cancelJob('j1')
  expect(h.chain.update).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }))
  expect(h.chain.eq).toHaveBeenCalledWith('id', 'j1')
  expect(h.chain.in).toHaveBeenCalledWith('status', ['queued', 'running'])
})

test('getJob devolve null se não existe', async () => {
  h.state.result = { data: null, error: null }
  expect(await getJob('x')).toBeNull()
  h.state.result = { data: row({ status: 'running', agent_id: 'a1' }), error: null }
  expect(await getJob('j1')).toMatchObject({ status: 'running', agentId: 'a1' })
})

test('downloadUrl pede signed URL de 10 min', async () => {
  expect(await downloadUrl('u1/j1/out.gcode.3mf')).toBe('https://signed')
  expect(h.createSignedUrl).toHaveBeenCalledWith('u1/j1/out.gcode.3mf', 600)
})

test('watchJob: Realtime filtrado por id entrega mudanças', () => {
  const cb = vi.fn()
  const stop = watchJob('j1', cb)
  expect(h.channel.on).toHaveBeenCalledWith('postgres_changes', expect.objectContaining({ table: 'jobs', filter: 'id=eq.j1' }), expect.any(Function))
  h.state.onChange?.({ new: row({ status: 'running' }) })
  expect(cb).toHaveBeenCalledWith(expect.objectContaining({ status: 'running' }))
  stop()
  expect(h.removeChannel).toHaveBeenCalled()
})

test('watchJob: polling de 5 s e para ao chegar em estado final', async () => {
  vi.useFakeTimers()
  const cb = vi.fn()
  const stop = watchJob('j1', cb)
  await vi.advanceTimersByTimeAsync(5000)
  expect(cb).toHaveBeenCalledTimes(1)
  h.state.result = { data: row({ status: 'done' }), error: null }
  await vi.advanceTimersByTimeAsync(5000)
  expect(cb).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(20000)
  expect(cb).toHaveBeenCalledTimes(2)
  stop()
})

test('watchJob: depois de cancelar a assinatura não chama mais', async () => {
  vi.useFakeTimers()
  const cb = vi.fn()
  const stop = watchJob('j1', cb)
  stop()
  await vi.advanceTimersByTimeAsync(10000)
  expect(cb).not.toHaveBeenCalled()
})

test('watchJob: depois do estado final, emissões atrasadas são ignoradas', () => {
  const cb = vi.fn()
  watchJob('j1', cb)
  h.state.onChange?.({ new: row({ status: 'done' }) })
  h.state.onChange?.({ new: row({ status: 'running' }) })
  h.state.onChange?.({ new: row({ status: 'failed' }) })
  expect(cb).toHaveBeenCalledTimes(1)
  expect(cb).toHaveBeenCalledWith(expect.objectContaining({ status: 'done' }))
})

test('watchJob: poll atrasado que volta depois do final não é emitido', async () => {
  vi.useFakeTimers()
  const cb = vi.fn()
  watchJob('j1', cb)
  let late: (r: unknown) => void = () => {}
  h.chain.maybeSingle.mockImplementationOnce(() => ({ ...h.chain, then: (r: (v: unknown) => unknown) => new Promise((res) => (late = res)).then(r) }))
  await vi.advanceTimersByTimeAsync(5000) // poll começa e fica pendente
  h.state.onChange?.({ new: row({ status: 'done' }) })
  late({ data: row({ status: 'queued' }), error: null })
  await vi.advanceTimersByTimeAsync(0)
  expect(cb).toHaveBeenCalledTimes(1)
  expect(cb).toHaveBeenCalledWith(expect.objectContaining({ status: 'done' }))
})

test('uploadJobFile sobe em <uid>/<id>/input.<ext> e devolve id e caminho', async () => {
  const out = await uploadJobFile(new Blob(['G1 X0']), 'peça.GCODE')
  expect(out.path).toBe(`u1/${out.id}/input.gcode`)
  expect(h.storageFrom).toHaveBeenCalledWith('job-files')
  expect((h.upload.mock.calls[0] as unknown as [string])[0]).toBe(out.path)
})

test('uploadJobFile propaga erro de upload', async () => {
  h.upload.mockResolvedValueOnce({ error: { message: 'cota' } })
  await expect(uploadJobFile(new Blob(['x']), 'a.gcode')).rejects.toThrow('cota')
})

test('createSliceSetJob sobe cada arquivo em input-<n> e insere um job slice-multi', async () => {
  const parts = [
    { file: new File(['a'], 'base.stl'), copies: 1 },
    { file: new File(['b'], 'Suporte ção.3MF'), copies: 2 },
  ]
  await createSliceSetJob(parts, { slicer: 'orca', machine: 'M', process: 'P', filaments: ['F'], plate: 0 })
  const paths = h.upload.mock.calls.map((c) => (c as unknown as [string])[0])
  expect(paths[0]).toMatch(/^u1\/[0-9a-f-]{36}\/input-0\.stl$/)
  expect(paths[1]).toMatch(/^u1\/[0-9a-f-]{36}\/input-1\.3mf$/)
  const inserted = h.chain.insert.mock.calls[0][0]
  expect(paths[0].split('/')[1]).toBe(inserted.id)
  expect(inserted).toMatchObject({
    kind: 'slice',
    requires: 'slice-multi:orca',
    payload: {
      machine: 'M',
      inputPath: paths[0],
      fileName: 'base.stl',
      inputs: [{ path: paths[0], fileName: 'base.stl', copies: 1 }, { path: paths[1], fileName: 'Suporte ção.3MF', copies: 2 }],
    },
  })
})

test('createSliceSetJob recusa arquivo acima de 50 MB e total acima de 150 MB sem subir nada', async () => {
  const big = (name: string, size: number) => { const f = new File(['x'], name); Object.defineProperty(f, 'size', { value: size }); return f }
  const payload = { slicer: 'orca' as const, machine: '', process: '', filaments: [] as string[], plate: 0 }
  await expect(createSliceSetJob([{ file: big('a.stl', 51 * 1024 * 1024), copies: 1 }, { file: big('b.stl', 1), copies: 1 }], payload)).rejects.toThrow(/a\.stl.*50 MB/)
  const mb = 50 * 1024 * 1024
  await expect(createSliceSetJob([1, 2, 3, 4].map((i) => ({ file: big(`p${i}.stl`, mb), copies: 1 })), payload)).rejects.toThrow(/150 MB/)
  expect(h.upload).not.toHaveBeenCalled()
  expect(h.chain.insert).not.toHaveBeenCalled()
})
