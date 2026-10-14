import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadToolpath } from './loadToolpath'

describe('loadToolpath (fallback sem Worker)', () => {
  it('parseia na thread principal', async () => {
    const data = new TextEncoder().encode('G1 X0 Y0 Z0.2\nG1 X5 Y0 E1\n').buffer as ArrayBuffer
    const t = await loadToolpath(data).promise
    expect(t.segmentCount).toBe(1)
  })
  it('decodifica latin1', async () => {
    const data = new TextEncoder().encode('; açúcar\nG1 X0 Y0 Z0.2\nG1 X5 Y0 E1\n').buffer as ArrayBuffer
    const t = await loadToolpath(data, { latin1: true, maxSegments: 100 }).promise
    expect(t.segmentCount).toBe(1)
  })
})

describe('loadToolpath (cancelamento)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('cancel termina o worker e não cai no fallback', async () => {
    const terminate = vi.fn()
    const fake: { onerror?: () => void; terminate: () => void; postMessage: () => void } = { terminate, postMessage() {} }
    vi.stubGlobal('Worker', function FakeWorker() { return fake })
    const data = new TextEncoder().encode('G1 X0 Y0 Z0.2\nG1 X5 Y0 E1\n').buffer as ArrayBuffer
    const load = loadToolpath(data)
    const settled = vi.fn()
    void load.promise.then(settled, settled)
    load.cancel()
    expect(terminate).toHaveBeenCalled()
    fake.onerror?.() // erro tardio do worker
    await new Promise((r) => setTimeout(r, 10))
    expect(settled).not.toHaveBeenCalled()
  })
})
