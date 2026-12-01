import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ list: vi.fn(), thumbs: vi.fn() }))
vi.mock('./slicedClient', async (orig) => ({
  ...(await orig<typeof import('./slicedClient')>()),
  listSlicedFiles: h.list,
  thumbUrls: h.thumbs,
}))

import { SlicedError, type SlicedFile } from './slicedClient'
import { useSlicedFiles } from './useSlicedFiles'

const file = (id: string): SlicedFile => ({
  id, agentId: null, source: 'folder', fileName: `${id}.gcode`, projectName: null, storagePath: `u/${id}`, thumbPath: null,
  materials: [], hours: null, printerModel: null, warnings: [], sizeBytes: 1, createdAt: 't',
})

beforeEach(() => {
  vi.clearAllMocks()
  h.thumbs.mockResolvedValue(new Map([['a', 'http://t/a']]))
})

test('ready com arquivos e miniaturas', async () => {
  h.list.mockResolvedValue([file('a')])
  const { result } = renderHook(() => useSlicedFiles())
  expect(result.current.status).toBe('loading')
  await waitFor(() => expect(result.current.status).toBe('ready'))
  expect(result.current.files).toHaveLength(1)
  expect(result.current.thumbs.get('a')).toBe('http://t/a')
})

test('empty', async () => {
  h.list.mockResolvedValue([])
  const { result } = renderHook(() => useSlicedFiles())
  await waitFor(() => expect(result.current.status).toBe('empty'))
})

test.each([
  ['offline', 'offline'],
  ['auth', 'signed-out'],
  ['unavailable', 'error'],
  ['unknown', 'error'],
] as const)('erro %s vira %s', async (kind, status) => {
  h.list.mockRejectedValue(new SlicedError(kind, 'msg'))
  const { result } = renderHook(() => useSlicedFiles())
  await waitFor(() => expect(result.current.status).toBe(status))
  expect(result.current.error).toBe('msg')
  expect(result.current.files).toEqual([])
})

test('reload refaz a consulta', async () => {
  h.list.mockResolvedValueOnce([]).mockResolvedValueOnce([file('a')])
  const { result } = renderHook(() => useSlicedFiles())
  await waitFor(() => expect(result.current.status).toBe('empty'))
  act(() => result.current.reload())
  await waitFor(() => expect(result.current.status).toBe('ready'))
  expect(h.list).toHaveBeenCalledTimes(2)
})

test('ao voltar a rede tenta de novo', async () => {
  h.list.mockRejectedValueOnce(new SlicedError('offline', 'sem net')).mockResolvedValueOnce([file('a')])
  const { result } = renderHook(() => useSlicedFiles())
  await waitFor(() => expect(result.current.status).toBe('offline'))
  act(() => { window.dispatchEvent(new Event('online')) })
  await waitFor(() => expect(result.current.status).toBe('ready'))
  expect(h.list).toHaveBeenCalledTimes(2)
})
