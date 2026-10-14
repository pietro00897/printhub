import { describe, expect, it } from 'vitest'
import { loadToolpath } from './loadToolpath'

describe('loadToolpath (fallback sem Worker)', () => {
  it('parseia na thread principal', async () => {
    const data = new TextEncoder().encode('G1 X0 Y0 Z0.2\nG1 X5 Y0 E1\n').buffer as ArrayBuffer
    const t = await loadToolpath(data)
    expect(t.segmentCount).toBe(1)
  })
  it('decodifica latin1', async () => {
    const data = new TextEncoder().encode('; açúcar\nG1 X0 Y0 Z0.2\nG1 X5 Y0 E1\n').buffer as ArrayBuffer
    const t = await loadToolpath(data, { latin1: true, maxSegments: 100 })
    expect(t.segmentCount).toBe(1)
  })
})
