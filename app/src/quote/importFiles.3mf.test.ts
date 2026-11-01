import { strToU8, zipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'

vi.mock('../viewer/loadModel', async () => {
  const three = await import('three')
  return {
    loadModel: () => ({ object: new three.Mesh(new three.BoxGeometry(100, 100, 100)), triangles: 12, size: [100, 100, 100] }),
  }
})
import { readImportFile } from './importFiles'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('3mf sem fatiamento é tratado como modelo cru', async () => {
  const zip = zipSync({ '3D/3dmodel.model': strToU8('<model/>') })
  const row = await readImportFile(new File([zip as BlobPart], 'modelo.3mf'), ctx)
  expect(row).toMatchObject({ kind: 'model', estimated: true, name: 'modelo' })
  // 1000 cm³ × 1,24 × 40% = 496 g
  expect(row.materials[0].grams).toBe(496)
})
