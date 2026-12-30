import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { parse3mf } from './threemf'

const SLICE_INFO = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <plate>
    <metadata key="index" value="1"/>
    <metadata key="prediction" value="3600"/>
    <filament id="1" type="PLA" color="#FFFFFF" used_m="3.4" used_g="10.5"/>
    <filament id="2" type="PLA" color="#000000" used_m="0" used_g="0"/>
  </plate>
  <plate>
    <metadata key="index" value="2"/>
    <metadata key="prediction" value="1800"/>
    <filament id="1" type="PLA" color="#FFFFFF" used_m="1.0" used_g="2.5"/>
  </plate>
</config>`

test('lê slice_info.config somando placas', () => {
  const zip = zipSync({
    'Metadata/slice_info.config': strToU8(SLICE_INFO),
    'Metadata/project_settings.config': strToU8(JSON.stringify({ printer_model: 'Flashforge AD5X' })),
  })
  const r = parse3mf(zip)
  expect(r.hours).toBeCloseTo(1.5, 5)
  expect(r.materials).toEqual([{ grams: 13, type: 'PLA', colorHex: '#FFFFFF', tool: 0 }])
  expect(r.printerModel).toBe('Flashforge AD5X')
  expect(r.warnings).toEqual([])
})

test('filamento 2 usado sozinho mantém o índice de ferramenta 1', () => {
  const xml = '<config><plate><metadata key="prediction" value="60"/><filament id="1" type="PLA" color="#FFFFFF" used_g="0"/><filament id="2" type="PETG" color="#000000" used_g="3"/></plate></config>'
  const r = parse3mf(zipSync({ 'Metadata/slice_info.config': strToU8(xml) }))
  expect(r.materials).toEqual([{ grams: 3, type: 'PETG', colorHex: '#000000', tool: 1 }])
})

test('usa o gcode embutido quando não há slice_info', () => {
  const zip = zipSync({ 'Metadata/plate_1.gcode': strToU8('; total estimated time: 2h 0m 0s\n; filament used [g] = 7.0\n') })
  const r = parse3mf(zip)
  expect(r.hours).toBe(2)
  expect(r.materials).toEqual([{ grams: 7, type: undefined, colorHex: undefined, tool: 0 }])
})

test('3MF só com modelo avisa que não está fatiado', () => {
  const r = parse3mf(zipSync({ '3D/3dmodel.model': strToU8('<model/>') }))
  expect(r.warnings).toEqual(['not-sliced'])
})

test('bytes inválidos viram corrupt-file', () => {
  expect(parse3mf(new Uint8Array([1, 2, 3])).warnings).toEqual(['corrupt-file'])
})

// Issue #89: projeto do Orca/Flash Studio salvo sem fatiar tem slice_info.config, mas sem tempo nem peso.
const UNSLICED_INFO = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header><header_item key="X-BBL-Client-Type" value="slicer"/></header>
  <plate>
    <metadata key="index" value="1"/>
    <metadata key="prediction" value="0"/>
    <metadata key="weight" value="0.00"/>
    <filament id="1" type="PLA" color="#FFFFFF" used_m="0" used_g="0"/>
  </plate>
</config>`

test('projeto com slice_info.config vazio conta como não fatiado', () => {
  const zip = zipSync({
    'Metadata/slice_info.config': strToU8(UNSLICED_INFO),
    'Metadata/project_settings.config': strToU8(JSON.stringify({ printer_model: 'Flashforge AD5X' })),
    '3D/3dmodel.model': strToU8('<model/>'),
  })
  expect(parse3mf(zip).warnings).toEqual(['not-sliced'])
})

test('slice_info.config só com cabeçalho conta como não fatiado', () => {
  const zip = zipSync({ 'Metadata/slice_info.config': strToU8('<config><header/></config>'), '3D/3dmodel.model': strToU8('<model/>') })
  expect(parse3mf(zip).warnings).toEqual(['not-sliced'])
})

test('slice_info.config vazio usa o G-code embutido quando ele existe', () => {
  const zip = zipSync({
    'Metadata/slice_info.config': strToU8('<config><header/></config>'),
    'Metadata/plate_1.gcode': strToU8('; total estimated time: 1h 30m 0s\n; filament used [g] = 12.5\n'),
  })
  const r = parse3mf(zip)
  expect(r.hours).toBe(1.5)
  expect(r.materials[0].grams).toBe(12.5)
})
