import { expect, test, vi } from 'vitest'
import { ChunkLoadError } from '../platform/loadChunk'
import { imageFromModel } from './itemImage'

vi.mock('../viewer/renderModel', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

test('falha ao baixar o three propaga ChunkLoadError (não vira ImageError)', async () => {
  await expect(imageFromModel(new File(['x'], 'peca.stl'), '#fff')).rejects.toBeInstanceOf(ChunkLoadError)
})
