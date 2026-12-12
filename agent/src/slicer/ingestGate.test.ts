import { describe, expect, it, vi } from 'vitest'
import { createIngestGate } from './ingestGate'

const input = { buf: Buffer.from('x'), name: 'a.gcode', source: 'moonraker' as const }

describe('createIngestGate', () => {
  it('sem vigia lança (o puxador não pode avançar o marcador)', async () => {
    const gate = createIngestGate({ swap: async () => {}, current: () => null })
    await expect(gate(input)).rejects.toThrow(/vigia de fatiados não está ativo/)
  })

  it('espera a troca do vigia e entrega ao vigia novo', async () => {
    let w: { ingestBuffer: ReturnType<typeof vi.fn> } | null = null
    const swap = (async () => {
      await Promise.resolve()
      w = { ingestBuffer: vi.fn(async () => 'processed') }
    })()
    const gate = createIngestGate({ swap: () => swap, current: () => w as never })
    expect(await gate(input)).toBe('processed')
  })
})
