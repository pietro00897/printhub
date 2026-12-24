import { strToU8, zipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'

vi.mock('../viewer/loadModel', async () => {
  const three = await import('three')
  return {
    loadModel: () => ({ object: new three.Mesh(new three.BoxGeometry(100, 100, 100)), triangles: 12, size: [100, 100, 100] }),
  }
})
import { readImportFile } from './importFiles'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('3mf sem fatiamento é tratado como modelo cru', async () => {
  const zip = zipSync({ '3D/3dmodel.model': strToU8('<model/>') })
  const row = await readImportFile(new File([zip as BlobPart], 'modelo.3mf'), ctx)
  expect(row).toMatchObject({ kind: 'model', estimated: true, name: 'modelo' })
  // 1000 cm³ × 1,24 × 40% = 496 g
  expect(row.materials[0].grams).toBe(496)
})

test('3mf fatiado multicor traz as trocas e usa o peso do arquivo como está (purga já inclusa)', async () => {
  const info = '<config><plate><metadata key="prediction" value="3600"/><filament id="1" type="PLA" color="#FFFFFF" used_g="10"/><filament id="2" type="PLA" color="#000000" used_g="4"/></plate></config>'
  const zip = zipSync({ 'Metadata/slice_info.config': strToU8(info), 'Metadata/plate_1.gcode': strToU8('T0\nT1\nT0\nT1\n') })
  const row = await readImportFile(new File([zip as BlobPart], 'multi.gcode.3mf'), ctx)
  expect(row).toMatchObject({ kind: 'sliced', estimated: false, hours: 1 })
  expect(row.parsed?.toolChanges).toBe(3)
  expect(row.materials.map((m) => m.grams)).toEqual([10, 4])
})
