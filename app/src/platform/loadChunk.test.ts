import { describe, expect, it, vi } from 'vitest'
import { ChunkLoadError, loadChunk } from './loadChunk'

describe('loadChunk', () => {
  it('devolve o módulo carregado', async () => {
    await expect(loadChunk(() => Promise.resolve({ a: 1 }))).resolves.toEqual({ a: 1 })
  })

  it('falha de carregamento vira ChunkLoadError', async () => {
    const cause = new TypeError('Failed to fetch dynamically imported module')
    const err = await loadChunk(() => Promise.reject(cause)).catch((e) => e)
    expect(err).toBeInstanceOf(ChunkLoadError)
    expect(err.cause).toBe(cause)
  })

  it('a segunda tentativa depois da falha chama o import de novo e funciona', async () => {
    const importer = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce({ ok: true })
    await expect(loadChunk(importer)).rejects.toBeInstanceOf(ChunkLoadError)
    await expect(loadChunk(importer)).resolves.toEqual({ ok: true })
    expect(importer).toHaveBeenCalledTimes(2)
  })
})
