import { describe, expect, it } from 'vitest'
import { slicerCommand, type SlicerArgs } from './command'

const a: SlicerArgs = {
  exe: 'C:\\Orca\\orca-slicer.exe',
  input: '/tmp/peca.stl',
  machine: '/p/machine/n4.json',
  process: '/p/process/020.json',
  filaments: ['/p/filament/pla.json', '/p/filament/petg.json'],
  outDir: '/tmp/out',
  outName: 'peca.gcode.3mf',
}

describe('slicerCommand', () => {
  it('monta os args do OrcaSlicer', () => {
    expect(slicerCommand('orca', a)).toEqual({
      file: 'C:\\Orca\\orca-slicer.exe',
      args: [
        '/tmp/peca.stl',
        '--load-settings', '/p/machine/n4.json;/p/process/020.json',
        '--load-filaments', '/p/filament/pla.json;/p/filament/petg.json',
        '--slice', '0',
        '--export-3mf', 'peca.gcode.3mf',
        '--outputdir', '/tmp/out',
      ],
    })
  })

  it('com dataDir, o comando começa com --datadir', () => {
    const { args } = slicerCommand('orca', { ...a, dataDir: '/home/x/OrcaSlicer' })
    expect(args.slice(0, 3)).toEqual(['--datadir', '/home/x/OrcaSlicer', '/tmp/peca.stl'])
    expect(slicerCommand('orca', { ...a, dataDir: null }).args[0]).toBe('/tmp/peca.stl')
  })

  it('o Orca-Flashforge usa a mesma sintaxe com o próprio executável', () => {
    const cmd = slicerCommand('orca-flashforge', { ...a, exe: '/opt/ff' })
    expect(cmd.file).toBe('/opt/ff')
    expect(cmd.args).toEqual(slicerCommand('orca', a).args)
  })

  it('omite --load-filaments sem filamentos', () => {
    expect(slicerCommand('orca', { ...a, filaments: [] }).args).not.toContain('--load-filaments')
  })

  it('mesa: repete os caminhos como posicionais e acrescenta os flags da mesa', () => {
    const cmd = slicerCommand('orca', { ...a, input: ['/t/0-a.stl', '/t/0-a.stl', '/t/1-b.stl'], table: true })
    expect(cmd.args).toEqual([
      '/t/0-a.stl', '/t/0-a.stl', '/t/1-b.stl',
      '--load-settings', '/p/machine/n4.json;/p/process/020.json',
      '--load-filaments', '/p/filament/pla.json;/p/filament/petg.json',
      '--slice', '0',
      '--export-3mf', 'peca.gcode.3mf',
      '--outputdir', '/tmp/out',
      '--arrange', '1', '--allow-rotations',
    ])
  })

  it('sem table, nada de flags da mesa', () => {
    expect(slicerCommand('orca', a).args).not.toContain('--arrange')
  })
})
