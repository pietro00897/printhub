import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { parseSlicedFile } from './parseSlicedFile'

const GCODE = '; total estimated time: 1h 0m 0s\n; filament used [g] = 5.0\n'

test('.gcode', async () => {
  const r = await parseSlicedFile(new File([GCODE], 'peca.gcode'))
  expect(r.hours).toBe(1)
  expect(r.materials[0].grams).toBe(5)
})

test('.gcode.3mf', async () => {
  const zip = zipSync({ 'Metadata/plate_1.gcode': strToU8(GCODE) })
  const r = await parseSlicedFile(new File([zip], 'peca.gcode.3mf'))
  expect(r.hours).toBe(1)
})

test('.gx com cabeçalho binário antes do gcode', async () => {
  const header = new Uint8Array([0x78, 0x67, 0x63, 0x6f, 0x64, 0x65, 0x00, 0xff, 0x3b, 0x00])
  const r = await parseSlicedFile(new File([header, GCODE], 'peca.gx'))
  expect(r.hours).toBe(1)
})

test('arquivo grande lê só começo e fim', async () => {
  const middle = 'G1 X1 Y1\n'.repeat(200_000)
  const r = await parseSlicedFile(new File(['; total estimated time: 3h 0m 0s\n', middle, '; filament used [g] = 9.0\n'], 'grande.gcode'))
  expect(r.hours).toBe(3)
  expect(r.materials[0].grams).toBe(9)
})

test('formato desconhecido', async () => {
  const r = await parseSlicedFile(new File(['x'], 'modelo.stl'))
  expect(r.warnings).toEqual(['unsupported-format'])
})
