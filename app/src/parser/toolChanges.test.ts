import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { countToolChanges, parseGcodeText } from './gcode'
import { parseSlicedFile } from './parseSlicedFile'
import { parse3mf } from './threemf'

const MULTI = '; total estimated time: 1h 0m 0s\n; filament used [g] = 5.0, 3.0\nG1 X1\nT0\nG1 X2\nT1\nM620 S1A\nT1\nT0\nT255\nT1000\nT0\nT1\n'
const SLICE_INFO = '<config><plate><metadata key="prediction" value="600"/><filament id="1" type="PLA" color="#FFFFFF" used_g="5"/><filament id="2" type="PLA" color="#000000" used_g="3"/></plate></config>'

test('conta só T que muda a ferramenta; ignora o primeiro, repetidos e T255/T1000', () => {
  expect(countToolChanges(MULTI)).toBe(3)
  expect(countToolChanges('T0\r\nG1\r\nT1\r\nT0\r\n')).toBe(2)
})

test('usa a contagem declarada no cabeçalho quando existe', () => {
  const r = parseGcodeText('; total estimated time: 1h\n; filament used [g] = 1, 2\n; total filament change = 7\n', { fullText: true })
  expect(r.toolChanges).toBe(7)
})

test('G-code de uma cor não traz trocas', () => {
  expect(parseGcodeText('; filament used [g] = 5\nT0\nT1\n', { fullText: true }).toolChanges).toBeUndefined()
})

test('gcode.3mf com slice_info soma as trocas e mantém o peso do fatiador (sem somar purga)', () => {
  const r = parse3mf(zipSync({ 'Metadata/slice_info.config': strToU8(SLICE_INFO), 'Metadata/plate_1.gcode': strToU8(MULTI) }))
  expect(r.toolChanges).toBe(3)
  expect(r.materials.map((m) => m.grams)).toEqual([5, 3])
})

test('3MF fatiado de uma cor só não conta trocas', () => {
  const xml = '<config><plate><metadata key="prediction" value="60"/><filament id="1" used_g="5"/></plate></config>'
  expect(parse3mf(zipSync({ 'Metadata/slice_info.config': strToU8(xml), 'Metadata/plate_1.gcode': strToU8(MULTI) })).toolChanges).toBeUndefined()
})

test('.gcode grande: conta as trocas lendo o arquivo todo em pedaços', async () => {
  const filler = '; x\n'.repeat(3_000_000) // ~12 MB: passa do head+tail
  const text = `; total estimated time: 1h\n${filler}T0\n${filler}T1\n${filler}T0\n; filament used [g] = 5.0, 3.0\n`
  const r = await parseSlicedFile(new File([text], 'grande.gcode'))
  expect(r.toolChanges).toBe(2)
})
