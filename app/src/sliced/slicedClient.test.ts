import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
  let result: { data?: unknown; error?: unknown } = { data: [], error: null }
  const chain: Record<string, ReturnType<typeof vi.fn>> = {}
  for (const m of ['select', 'order', 'limit']) chain[m] = vi.fn(() => ({ ...chain, then: (r: never, j: never) => Promise.resolve(result).then(r, j) }))
  return {
    chain,
    from: vi.fn(() => chain),
    getSession: vi.fn(),
    createSignedUrls: vi.fn(),
    download: vi.fn(),
    bucket: vi.fn(),
    setResult: (r: typeof result) => { result = r },
  }
})
vi.mock('../cloud/supabase', () => ({
  supabase: {
    from: h.from,
    auth: { getSession: h.getSession },
    storage: { from: h.bucket },
  },
}))

import { downloadSlicedFile, fromRow, listSlicedFiles, SlicedError, slicedDisplayName, slicedTotalGrams, thumbUrls, type SlicedFile } from './slicedClient'

const base: SlicedFile = {
  id: 'f1', agentId: null, source: 'folder', fileName: 'a.gcode', projectName: null, storagePath: 'u/abc.gcode', thumbPath: null,
  materials: [], hours: null, printerModel: null, warnings: [], sizeBytes: 1, createdAt: 't',
}

beforeEach(() => {
  vi.clearAllMocks()
  h.setResult({ data: [], error: null })
  h.getSession.mockResolvedValue({ data: { session: { user: { id: 'u' } } } })
  h.bucket.mockReturnValue({ createSignedUrls: h.createSignedUrls, download: h.download })
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

test('fromRow converte e tolera lixo', () => {
  const f = fromRow({
    id: 'x', agent_id: 'a', source: 'moonraker', file_name: 'n.3mf', project_name: ' P ', storage_path: 'u/x.3mf', thumb_path: 'u/x.png',
    materials: [{ tool: '1', grams: '12.5', type: 'PLA', colorHex: '#fff' }, null, { tool: 0, grams: 'abc' }],
    hours: '2.5', printer_model: 'AD5X', warnings: ['w', 3], size_bytes: '2048', created_at: 't',
  })
  expect(f.source).toBe('moonraker')
  expect(f.materials).toEqual([{ tool: 1, grams: 12.5, type: 'PLA', colorHex: '#fff' }, { tool: 0, grams: null, type: null, colorHex: null }])
  expect(f.hours).toBe(2.5)
  expect(f.sizeBytes).toBe(2048)
  expect(f.warnings).toEqual(['w'])
  expect(fromRow({ id: 'y', materials: 'ruim' }).materials).toEqual([])
})

test('nome de exibição', () => {
  expect(slicedDisplayName({ ...base, projectName: '  Suporte  ' })).toBe('Suporte')
  expect(slicedDisplayName({ ...base, fileName: '.1234.1.gcode' })).toBe('1234.1')
  expect(slicedDisplayName({ ...base, fileName: 'peça.gcode.3mf' })).toBe('peça')
  expect(slicedDisplayName({ ...base, fileName: '9004.3mf' })).toBe('9004')
  expect(slicedDisplayName({ ...base, fileName: '.gcode' })).not.toBe('')
  expect(slicedDisplayName({ ...base, fileName: '' })).not.toBe('')
})

test('soma de gramas', () => {
  const m = (grams: number | null) => ({ tool: 0, grams, type: null, colorHex: null })
  expect(slicedTotalGrams({ materials: [m(10), m(null), m(5.5)] })).toBe(15.5)
  expect(slicedTotalGrams({ materials: [m(null)] })).toBeNull()
  expect(slicedTotalGrams({ materials: [] })).toBeNull()
})

test('listSlicedFiles consulta ordenado e limitado', async () => {
  h.setResult({ data: [{ id: 'a', file_name: 'x.gcode', storage_path: 'u/x' }], error: null })
  const r = await listSlicedFiles({ limit: 7 })
  expect(h.from).toHaveBeenCalledWith('sliced_files')
  expect(h.chain.order).toHaveBeenCalledWith('created_at', { ascending: false })
  expect(h.chain.limit).toHaveBeenCalledWith(7)
  expect(r[0].id).toBe('a')
})

test('erros viram SlicedError tipado', async () => {
  h.getSession.mockResolvedValue({ data: { session: null } })
  await expect(listSlicedFiles()).rejects.toMatchObject({ kind: 'auth' })
  h.getSession.mockResolvedValue({ data: { session: {} } })
  h.setResult({ data: null, error: { message: 'JWT expired', status: 401 } })
  await expect(listSlicedFiles()).rejects.toMatchObject({ kind: 'auth' })
  h.setResult({ data: null, error: { message: 'boom', status: 503 } })
  await expect(listSlicedFiles()).rejects.toMatchObject({ kind: 'unavailable' })
  h.setResult({ data: null, error: { message: 'TypeError: Failed to fetch' } })
  await expect(listSlicedFiles()).rejects.toMatchObject({ kind: 'offline' })
  h.setResult({ data: null, error: { message: 'outra coisa' } })
  const e = await listSlicedFiles().catch((x) => x)
  expect(e).toBeInstanceOf(SlicedError)
  expect(e.kind).toBe('unknown')
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
  await expect(listSlicedFiles()).rejects.toMatchObject({ kind: 'offline' })
})

test('thumbUrls: um createSignedUrls só, com TTL de 1 h', async () => {
  h.createSignedUrls.mockResolvedValue({ data: [{ path: 'u/1.png', signedUrl: 'http://s/1', error: null }, { path: 'u/2.png', signedUrl: null, error: 'x' }], error: null })
  const files = [{ ...base, id: '1', thumbPath: 'u/1.png' }, { ...base, id: '2', thumbPath: 'u/2.png' }, { ...base, id: '3' }]
  const m = await thumbUrls(files)
  expect(h.createSignedUrls).toHaveBeenCalledTimes(1)
  expect(h.createSignedUrls).toHaveBeenCalledWith(['u/1.png', 'u/2.png'], 3600)
  expect([...m.entries()]).toEqual([['1', 'http://s/1']])
})

test('thumbUrls: falha ou nenhuma miniatura não derruba', async () => {
  expect((await thumbUrls([base])).size).toBe(0)
  expect(h.createSignedUrls).not.toHaveBeenCalled()
  h.createSignedUrls.mockResolvedValue({ data: null, error: { message: 'x' } })
  expect((await thumbUrls([{ ...base, thumbPath: 'u/1.png' }])).size).toBe(0)
  h.createSignedUrls.mockRejectedValue(new Error('rede'))
  expect((await thumbUrls([{ ...base, thumbPath: 'u/1.png' }])).size).toBe(0)
})

test('downloadSlicedFile nomeia pelo projeto e mantém a extensão', async () => {
  h.download.mockResolvedValue({ data: new Blob(['abc']), error: null })
  const file = await downloadSlicedFile({ ...base, projectName: 'Suporte', fileName: '.1234.1.gcode', storagePath: 'u/abc.gcode' })
  expect(h.bucket).toHaveBeenCalledWith('sliced-files')
  expect(h.download).toHaveBeenCalledWith('u/abc.gcode')
  expect(file.name).toBe('Suporte.gcode')
  expect(file.size).toBe(3)
  h.download.mockResolvedValue({ data: new Blob(['x']), error: null })
  expect((await downloadSlicedFile({ ...base, projectName: 'P', fileName: 'p.gcode.3mf', storagePath: 'u/abc' })).name).toBe('P.gcode.3mf')
})

test('downloadSlicedFile sem extensão no storagePath usa a do fileName', async () => {
  h.download.mockResolvedValue({ data: new Blob(['x']), error: null })
  expect((await downloadSlicedFile({ ...base, projectName: 'Q', fileName: 'q.gcode', storagePath: 'u/semext' })).name).toBe('Q.gcode')
  expect((await downloadSlicedFile({ ...base, projectName: 'R', fileName: 'r.gcode.3mf', storagePath: 'u/semext' })).name).toBe('R.gcode.3mf')
})

test('downloadSlicedFile classifica erro', async () => {
  h.download.mockResolvedValue({ data: null, error: { message: 'Object not found', status: 404 } })
  await expect(downloadSlicedFile(base)).rejects.toBeInstanceOf(SlicedError)
})
