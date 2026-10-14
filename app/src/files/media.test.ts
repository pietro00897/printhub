import { afterEach, expect, test, vi } from 'vitest'
import { compressImage, downscaleDataUrl, fileKind, fitWithin, makeThumb } from './media'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('fileKind classifica por extensão e mime', () => {
  expect(fileKind('A.STL', '')).toBe('stl')
  expect(fileKind('x.3mf', '')).toBe('3mf')
  expect(fileKind('x.gcode.3mf', '')).toBe('3mf')
  expect(fileKind('x.obj', '')).toBe('obj')
  expect(fileKind('x.gcode', '')).toBe('gcode')
  expect(fileKind('x.gco', '')).toBe('gcode')
  expect(fileKind('x.gx', '')).toBe('gcode')
  expect(fileKind('foto.jpg', 'image/jpeg')).toBe('photo')
  expect(fileKind('IMG_001.JPG', '')).toBe('photo')
  expect(fileKind('nota.pdf', 'application/pdf')).toBe('other')
})

test('fitWithin mantém proporção e nunca aumenta', () => {
  expect(fitWithin(3200, 1600, 1600)).toEqual({ width: 1600, height: 800 })
  expect(fitWithin(1000, 4000, 1000)).toEqual({ width: 250, height: 1000 })
  expect(fitWithin(100, 50, 1600)).toEqual({ width: 100, height: 50 })
})

function mockCanvas() {
  const drawImage = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => cb(new Blob(['j'], { type: 'image/jpeg' })))
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AAAA')
  const close = vi.fn()
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 3200, height: 1600, close }))
  return { drawImage, close }
}

test('compressImage reduz para o máximo e gera jpeg', async () => {
  const { drawImage, close } = mockCanvas()
  const out = await compressImage(new Blob(['x'], { type: 'image/png' }))
  expect(out.type).toBe('image/jpeg')
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1600, 800)
  expect(close).toHaveBeenCalled()
})

test('makeThumb devolve data URL de blob e de canvas', async () => {
  const { drawImage } = mockCanvas()
  expect(await makeThumb(new Blob(['x']))).toBe('data:image/jpeg;base64,AAAA')
  expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 256, 128)
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 512
  expect(await makeThumb(c, 128)).toBe('data:image/jpeg;base64,AAAA')
  expect(drawImage).toHaveBeenLastCalledWith(c, 0, 0, 128, 128)
})

test('downscaleDataUrl decodifica e reduz', async () => {
  mockCanvas()
  expect(await downscaleDataUrl('data:image/png;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA')
})
