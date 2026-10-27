import { beforeEach, describe, expect, it, vi } from 'vitest'

const compressImage = vi.fn()
const loadModel = vi.fn()
const renderModelImage = vi.fn()
const disposeObject = vi.fn()

vi.mock('../viewer/dispose', () => ({ disposeObject: (...a: unknown[]) => disposeObject(...a) }))
vi.mock('../files/media', () => ({ compressImage: (...a: unknown[]) => compressImage(...a) }))
vi.mock('../viewer/loadModel', () => ({ loadModel: (...a: unknown[]) => loadModel(...a) }))
vi.mock('../viewer/renderModel', () => ({
  renderModelImage: (...a: unknown[]) => renderModelImage(...a),
}))

import { ImageError, imageFromModel, imageFromUpload, MAX_IMAGE_BYTES, modelKindOf } from './itemImage'

beforeEach(() => {
  compressImage.mockReset()
  loadModel.mockReset()
  renderModelImage.mockReset()
  disposeObject.mockReset()
})

describe('imageFromUpload', () => {
  it('rejeita arquivos acima de 15 MB', async () => {
    const big = new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], 'x.jpg', { type: 'image/jpeg' })
    await expect(imageFromUpload(big)).rejects.toThrow(new ImageError('Imagem grande demais.'))
    expect(compressImage).not.toHaveBeenCalled()
  })

  it('comprime para JPEG e devolve data URL', async () => {
    compressImage.mockResolvedValue(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }))
    const img = await imageFromUpload(new File(['a'], 'x.png', { type: 'image/png' }))
    expect(img.source).toBe('upload')
    expect(img.dataUrl.startsWith('data:image/jpeg')).toBe(true)
    expect(compressImage).toHaveBeenCalledWith(expect.any(File), 800, 0.8)
  })

  it('falha ao decodificar vira ImageError', async () => {
    compressImage.mockRejectedValue(new Error('boom'))
    await expect(imageFromUpload(new File(['a'], 'x.png'))).rejects.toThrow(
      'Não consegui abrir esta imagem.',
    )
  })
})

describe('modelKindOf', () => {
  it('reconhece extensões 3D', () => {
    expect(modelKindOf('peça.STL')).toBe('stl')
    expect(modelKindOf('a.3mf')).toBe('3mf')
    expect(modelKindOf('a.obj')).toBe('obj')
    expect(modelKindOf('a.png')).toBeNull()
  })
})

describe('imageFromModel', () => {
  it('renderiza o modelo', async () => {
    loadModel.mockReturnValue({ object: {}, triangles: 1, size: [1, 1, 1] })
    renderModelImage.mockResolvedValue('data:image/jpeg;base64,AAAA')
    const img = await imageFromModel(new File(['x'], 'a.stl'), '#ff0000')
    expect(img).toEqual({ dataUrl: 'data:image/jpeg;base64,AAAA', source: 'model' })
    expect(renderModelImage).toHaveBeenCalledWith(expect.anything(), '#ff0000')
  })

  it('libera o modelo carregado após renderizar', async () => {
    const object = {}
    loadModel.mockReturnValue({ object, triangles: 1, size: [1, 1, 1] })
    renderModelImage.mockResolvedValue('data:image/jpeg;base64,AAAA')
    await imageFromModel(new File(['x'], 'a.stl'), '#ff0000')
    expect(disposeObject).toHaveBeenCalledTimes(1)
    expect(disposeObject).toHaveBeenCalledWith(object)
  })

  it('libera o modelo quando a renderização falha', async () => {
    const object = {}
    loadModel.mockReturnValue({ object, triangles: 1, size: [1, 1, 1] })
    renderModelImage.mockRejectedValue(new Error('gl'))
    await expect(imageFromModel(new File(['x'], 'a.stl'), '#fff')).rejects.toThrow(
      'Não consegui gerar a imagem deste arquivo. Envie uma foto.',
    )
    expect(disposeObject).toHaveBeenCalledTimes(1)
    expect(disposeObject).toHaveBeenCalledWith(object)
  })

  it('qualquer falha vira ImageError', async () => {
    loadModel.mockImplementation(() => {
      throw new Error('inválido')
    })
    await expect(imageFromModel(new File(['x'], 'a.stl'), '#fff')).rejects.toThrow(
      'Não consegui gerar a imagem deste arquivo. Envie uma foto.',
    )
  })
})
