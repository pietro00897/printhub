import { expect, test, vi } from 'vitest'
import { openExternal } from './openExternal'

test('no navegador usa window.open', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  await openExternal('https://wa.me/?text=oi')
  expect(open).toHaveBeenCalledWith('https://wa.me/?text=oi', '_blank')
})
