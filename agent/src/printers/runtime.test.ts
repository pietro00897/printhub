import { describe, expect, it, vi } from 'vitest'
import { createPrinterRuntime } from './runtime'

describe('createPrinterRuntime', () => {
  it('publica capabilities (com homeAxes no Moonraker) sem segredos', () => {
    const cloud = {} as never
    const rt = createPrinterRuntime(
      [
        { printerId: 'a', driver: 'moonraker', host: '10.0.0.2', apiKey: 'SEGREDO', camera: { snapshotUrl: null, streamUrl: null }, lightGcode: null },
        { printerId: 'b', driver: 'flashforge', host: '10.0.0.3', serialNumber: 'SN', checkCode: 'CHECK' },
      ],
      cloud,
      { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    )
    expect(rt.published[0].capabilities).toContain('homeAxes')
    expect(rt.published[1].capabilities).toContain('home')
    expect(rt.published[1].capabilities).not.toContain('homeAxes')
    expect(JSON.stringify(rt.published)).not.toMatch(/SEGREDO|CHECK|SN"/)
  })
})
