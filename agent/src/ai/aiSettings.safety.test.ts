import { expect, it, vi } from 'vitest'
import { createAiSettings } from './aiSettings'

it.each([
  [{ autoPauseMin: 5 }, 0, false],
  [{ enabled: 'true', autoPauseMin: 5 }, 0, false],
  [{ enabled: true, autoPauseMin: 0 }, 0, false],
  [{ enabled: false, autoPauseMin: 5 }, 5, false],
  [{ enabled: true, sensitivity: 'media', autoPauseMin: 5 }, 5, true],
  [{ enabled: true, autoPauseMin: 120 }, 120, true],
  [{ enabled: true, autoPauseMin: 120.001 }, 0, false],
  [{ enabled: true, autoPauseMin: 40000 }, 0, false],
] as const)('REV-D/D2: contrato remoto %j apresenta prazo %s e autorização %s', async (ai, minutes, authorized) => {
  const settings = createAiSettings({
    cloud: { fetchRecords: async (kind) => kind === 'printers' ? [{ id: 'p', data: { ai } }] : [] },
    log: { warn: vi.fn() },
  })
  await settings.refresh()
  expect(settings.printer('p').autoPauseMin).toBe(minutes)
  expect(settings.pauseAuthorization('p') !== null).toBe(authorized)
  settings.stop()
})
