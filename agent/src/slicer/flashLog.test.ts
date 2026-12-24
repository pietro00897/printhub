import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeLog, parseFlashStudioLog } from './flashLog'

const fx = (n: string): string => readFileSync(join(__dirname, '__fixtures__', n), 'utf8')

describe('parseFlashStudioLog', () => {
  it('log bom: projeto, nome de destino e slots do IFS', () => {
    const r = parseFlashStudioLog(fx('flashstudio-good.log'), '9004')
    expect(r.projectName).toBe('peca_ajustada_PLA_otimizado')
    expect(r.gcodeDstName).toBe('Bia ajustado.3mf')
    expect(r.slots).toEqual([
      { toolId: 0, slotId: 2, materialName: 'PLA', color: '#161616' },
      { toolId: 1, slotId: 4, materialName: 'PETG', color: '#A0A0A0FF' },
    ])
  })

  it('sem slots: devolve só o que achou', () => {
    const r = parseFlashStudioLog(fx('flashstudio-noslots.log'), '9004')
    expect(r.projectName).toBe('peca_simples')
    expect(r.gcodeDstName).toBeUndefined()
    expect(r.slots).toEqual([])
  })

  it('formato desconhecido ou lixo não lança e não inventa nada', () => {
    expect(parseFlashStudioLog(fx('flashstudio-unknown.log'))).toEqual({ slots: [] })
    expect(parseFlashStudioLog('')).toEqual({ slots: [] })
    expect(parseFlashStudioLog(undefined as unknown as string)).toEqual({ slots: [] })
    expect(parseFlashStudioLog('\u0000\u0001\ufffd'.repeat(1000), '12')).toEqual({ slots: [] })
  })

  it('com pid, usa o envio daquele arquivo e ignora o que veio depois', () => {
    const text = [
      'set_project_filename: C:\\a\\primeiro.3mf',
      'onSendClicked gcodeDstName=Primeiro.3mf toolId=0, slotId=1, materialName=PLA, slotMaterialColor=#111111',
      'export_temp_file: slice_path: C:\\t\\orca-flashforge\\slice\\100.3mf',
      'set_project_filename: C:\\a\\segundo.3mf',
      'onSendClicked gcodeDstName=Segundo.3mf toolId=0, slotId=3, materialName=PETG, slotMaterialColor=#222222',
      'export_temp_file: slice_path: C:\\t\\orca-flashforge\\slice\\200.3mf',
    ].join('\n')
    const a = parseFlashStudioLog(text, '100')
    expect(a.projectName).toBe('primeiro')
    expect(a.slots).toEqual([{ toolId: 0, slotId: 1, materialName: 'PLA', color: '#111111' }])
    const b = parseFlashStudioLog(text, '200')
    expect(b.gcodeDstName).toBe('Segundo.3mf')
    expect(b.slots[0].slotId).toBe(3)
    expect(parseFlashStudioLog(text).projectName).toBe('segundo')
  })

  it('log real do Flash Studio 1.7.23', () => {
    const r = parseFlashStudioLog(fx('flashstudio-real.log'), '9004')
    expect(r.projectName).toBe('peca_ajustada_PLA_otimizado')
    expect(r.gcodeDstName).toBe('peca_ajustada_PLA_otimizado.3mf')
    expect(r.slots).toEqual([
      { toolId: 0, slotId: 2, materialName: 'PLA', color: '#161616' },
      { toolId: 1, slotId: 3, materialName: 'PLA', color: '#BCBCBC' },
    ])
  })

  it('set_project_filename: empty não é projeto', () => {
    const a = String.raw`x set_project_filename: C:\a\um.3mf` + '\ny set_project_filename: empty\n'
    expect(parseFlashStudioLog(a).projectName).toBeUndefined()
    const b = 'x set_project_filename: empty\n' + String.raw`y set_project_filename: C:\a\dois.3mf` + '\n'
    expect(parseFlashStudioLog(b).projectName).toBe('dois')
  })

  it('leitura tolerante a bytes inválidos e a acentos', () => {
    const slot = '\nonSendClicked mappings=[{toolId=0, slotId=2, materialName=PLA, slotMaterialColor=#161616}]\n'
    const latin = Buffer.concat([
      Buffer.from(String.raw`set_project_filename: C:\Users\Jo`),
      Buffer.from([0xe3]),
      Buffer.from(String.raw`o\peca.3mf` + '\n'),
      Buffer.from([0x00, 0xff, 0xfe]),
      Buffer.from(slot),
    ])
    const r = parseFlashStudioLog(decodeLog(latin))
    expect(r.projectName).toBe('peca')
    expect(r.slots).toHaveLength(1)
    const utf = Buffer.from(String.raw`set_project_filename: C:\Users\João\peça_ã.3mf` + '\n', 'utf8')
    expect(parseFlashStudioLog(decodeLog(utf)).projectName).toBe('peça_ã')
  })
})
