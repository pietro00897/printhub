import { afterEach, expect, test, vi } from 'vitest'

const native = vi.hoisted(() => ({ value: false }))
const writeFile = vi.hoisted(() => vi.fn().mockResolvedValue({ uri: 'file:///cache/a.stl' }))
const deleteFile = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const share = vi.hoisted(() => vi.fn().mockResolvedValue({}))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.value } }))
vi.mock('@capacitor/filesystem', () => ({ Filesystem: { writeFile, deleteFile }, Directory: { Cache: 'CACHE' } }))
vi.mock('@capacitor/share', () => ({ Share: { share } }))

import { exportFile } from './exportFile'

afterEach(() => {
  native.value = false
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

test('no navegador baixa via <a download>', async () => {
  const create = vi.fn().mockReturnValue('blob:x')
  const revoke = vi.fn()
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('a.stl')
    expect(this.href).toBe('blob:x')
  })
  vi.useFakeTimers()
  await exportFile('a.stl', 'model/stl', new Uint8Array([1]).buffer)
  expect(click).toHaveBeenCalled()
  expect(revoke).not.toHaveBeenCalled()
  vi.runAllTimers()
  vi.useRealTimers()
  expect(revoke).toHaveBeenCalledWith('blob:x')
  expect(writeFile).not.toHaveBeenCalled()
})

test('no Capacitor grava no cache e compartilha', async () => {
  native.value = true
  await exportFile('a.stl', 'model/stl', new Uint8Array([72, 105]).buffer)
  expect(writeFile).toHaveBeenCalledWith({ path: 'a.stl', data: 'SGk=', directory: 'CACHE' })
  expect(share).toHaveBeenCalledWith({ files: ['file:///cache/a.stl'] })
})

test('apaga o arquivo do cache depois de compartilhar', async () => {
  native.value = true
  await exportFile('a.stl', 'model/stl', new Uint8Array([1]).buffer)
  expect(deleteFile).toHaveBeenCalledWith({ path: 'a.stl', directory: 'CACHE' })
})

test('apaga o cache mesmo se o compartilhamento falhar, ignorando erro de limpeza', async () => {
  native.value = true
  share.mockRejectedValueOnce(new Error('cancelado'))
  deleteFile.mockRejectedValueOnce(new Error('nada'))
  await expect(exportFile('a.stl', 'model/stl', new Uint8Array([1]).buffer)).rejects.toThrow('cancelado')
  expect(deleteFile).toHaveBeenCalled()
})
