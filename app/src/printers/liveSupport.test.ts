import { expect, test } from 'vitest'
import { liveUnsupportedBrand } from './liveSupport'

test('Bambu Lab não tem acompanhamento ao vivo; Klipper e Flashforge têm', () => {
  expect(liveUnsupportedBrand('Bambu Lab A1 Mini (exemplo)')).toBe('Bambu Lab')
  expect(liveUnsupportedBrand('minha bambulab p1s')).toBe('Bambu Lab')
  expect(liveUnsupportedBrand('Elegoo Neptune 4 Pro')).toBeNull()
  expect(liveUnsupportedBrand('Flashforge AD5X')).toBeNull()
})
