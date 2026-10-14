import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseSlicedFile } from '../../app/src/parser/parseSlicedFile'
import { installDomShim } from './domShim'

const sliceInfo = `<?xml version="1.0" encoding="UTF-8"?>
<config><plate>
<metadata key="index" value="1"/><metadata key="prediction" value="7200"/>
<filament id="1" type="PLA" color="#FF0000" used_m="1" used_g="12.5"/>
</plate></config>`

describe('installDomShim + parseSlicedFile', () => {
  it('lê horas e gramas de um 3MF fatiado em Node', async () => {
    installDomShim()
    const zip = zipSync({
      'Metadata/slice_info.config': strToU8(sliceInfo),
      'Metadata/project_settings.config': strToU8('{"printer_model":"Neptune 4 Pro"}'),
    })
    const file = new File([zip], 'peca.gcode.3mf')
    const parsed = await parseSlicedFile(file)
    expect(parsed.hours).toBeCloseTo(2)
    expect(parsed.materials).toEqual([{ grams: 12.5, type: 'PLA', colorHex: '#FF0000', tool: 0 }])
    expect(parsed.printerModel).toBe('Neptune 4 Pro')
    expect(parsed.warnings).toEqual([])
  })

  it('trata atributos ausentes como indefinidos', async () => {
    installDomShim()
    const info = '<config><plate><filament id="1" used_g="3"/></plate></config>'
    const file = new File([zipSync({ 'Metadata/slice_info.config': strToU8(info) })], 'a.3mf')
    const parsed = await parseSlicedFile(file)
    expect(parsed.materials[0].type).toBeUndefined()
    expect(parsed.materials[0].colorHex).toBeUndefined()
    expect(parsed.warnings).toContain('hours-not-found')
  })
})
