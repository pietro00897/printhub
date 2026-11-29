import { join, sep } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { beforeAll, describe, expect, it } from 'vitest'
import type { JobRow } from '../cloud'
import type { AgentConfig } from '../config'
import { installDomShim } from '../domShim'
import type { RunResult } from '../slicer/run'
import { handleSlice, type SliceDeps, type SliceFs } from './slice'

const sliceInfo = `<?xml version="1.0" encoding="UTF-8"?>
<config><plate>
<metadata key="index" value="1"/><metadata key="prediction" value="3600"/>
<filament id="1" type="PLA" color="#00FF00" used_m="1" used_g="20"/>
</plate></config>`
const slicedZip = zipSync({
  'Metadata/slice_info.config': strToU8(sliceInfo),
  'Metadata/project_settings.config': strToU8('{"printer_model":"Neptune 4 Pro"}'),
})

const config: AgentConfig = {
  name: 'x',
  locationId: null,
  supabaseUrl: 'u',
  supabaseAnonKey: 'k',
  slicers: { orca: { exe: '/o/orca', profilesDir: '/p', dataDir: null } },
  market: { amazon: false, shopee: false, browser: 'chromium' },
  printers: [],
  ai: { enabled: true, intervalS: 15, modelPath: null, modelUrl: 'u', modelSha256: 'h', threads: 2 },
  watchFolders: [],
}

const job: JobRow = {
  id: 'job1',
  owner_id: 'user1',
  kind: 'slice',
  status: 'running',
  requires: 'slice:orca',
  payload: {
    slicer: 'orca',
    inputPath: 'user1/job1/peca.stl',
    fileName: 'peca.stl',
    machine: 'Neptune 4 Pro 0.4',
    process: '0.20mm Standard',
    filaments: ['PLA Genérico'],
    plate: 0,
  },
  result: null,
  error: null,
  agent_id: 'a',
  attempts: 1,
  created_at: '',
}

const profiles = {
  machine: [{ name: 'Neptune 4 Pro 0.4', file: '/p/machine/n4.json' }],
  process: [{ name: '0.20mm Standard', file: '/p/process/020.json' }],
  filament: [{ name: 'PLA Genérico', file: '/p/filament/pla.json' }],
}

function setup(runResult: Partial<RunResult> = {}, outputs: Record<string, Uint8Array> = { 'peca.gcode.3mf': slicedZip }) {
  const files = new Map<string, Uint8Array>()
  const removedDirs: string[] = []
  const fs: SliceFs = {
    mkdtemp: async (prefix) => `${prefix}XYZ`,
    mkdir: async () => {},
    writeFile: async (p, d) => {
      files.set(p, d)
    },
    readFile: async (p) => Buffer.from(files.get(p) ?? new Uint8Array()),
    readdir: async (p) => [...files.keys()].filter((k) => k.startsWith(`${p}${sep}`)).map((k) => k.slice(p.length + 1)),
    rm: async (p) => {
      removedDirs.push(p)
    },
  }
  const uploads: Array<[string, number, string]> = []
  const runs: Array<{ cmd: unknown; opts: unknown }> = []
  const deps: SliceDeps = {
    cloud: {
      download: async () => Buffer.from('STL'),
      upload: async (p, d, t) => {
        uploads.push([p, d.byteLength, t])
      },
    },
    config,
    fs,
    tmpRoot: '/tmp',
    scanProfiles: async () => profiles,
    run: async (cmd, opts) => {
      runs.push({ cmd, opts })
      const out = (cmd.args[cmd.args.indexOf('--outputdir') + 1])
      for (const [name, data] of Object.entries(outputs)) files.set(join(out, name), data)
      return { code: 0, log: ['ok'], timedOut: false, aborted: false, ...runResult }
    },
  }
  return { deps, files, uploads, removedDirs, runs }
}

describe('handleSlice', () => {
  beforeAll(() => installDomShim())

  it('baixa, fatia, lê, sobe a saída e devolve a entrada para o loop apagar', async () => {
    const { deps, files, uploads, removedDirs, runs } = setup()
    const r = await handleSlice(job, deps)
    const T = join('/tmp', 'printhub-XYZ')
    expect(files.get(join(T, 'peca.stl'))).toEqual(Buffer.from('STL'))
    const cmd = runs[0].cmd as { file: string; args: string[] }
    expect(cmd.file).toBe('/o/orca')
    expect(cmd.args).toEqual([
      join(T, 'peca.stl'),
      '--load-settings', `${profiles.machine[0].file};${profiles.process[0].file}`,
      '--load-filaments', profiles.filament[0].file,
      '--slice', '0',
      '--export-3mf', 'peca.gcode.3mf',
      '--outputdir', join(T, 'out'),
    ])
    expect((runs[0].opts as { timeoutMs: number }).timeoutMs).toBe(15 * 60 * 1000)
    expect(r.outputPath).toBe('user1/job1/output.gcode.3mf')
    expect(r.outputName).toBe('peca.gcode.3mf')
    expect(r.log).toEqual(['ok'])
    expect(r.parsed.hours).toBeCloseTo(1)
    expect(r.parsed.materials).toEqual([{ grams: 20, type: 'PLA', colorHex: '#00FF00', tool: 0 }])
    expect(r.parsed.printerModel).toBe('Neptune 4 Pro')
    expect(uploads).toEqual([['user1/job1/output.gcode.3mf', slicedZip.byteLength, 'application/octet-stream']])
    expect(r.cleanup).toEqual(['user1/job1/peca.stl'])
    expect(removedDirs).toEqual([T])
  })

  it('aceita saída .gcode quando não há .gcode.3mf', async () => {
    const { deps } = setup({}, { 'peca.gcode': strToU8('; estimated printing time (normal mode) = 1h 0m 0s\n') })
    const r = await handleSlice(job, deps)
    expect(r.outputName).toBe('peca.gcode')
    expect(r.outputPath).toBe('user1/job1/output.gcode')
  })

  it('passa o dataDir da config ao fatiador (--datadir primeiro)', async () => {
    const { deps, runs } = setup()
    const withDir = { ...config, slicers: { orca: { ...config.slicers.orca!, dataDir: '/orca-data' } } }
    await handleSlice(job, { ...deps, config: withDir })
    expect((runs[0].cmd as { args: string[] }).args.slice(0, 2)).toEqual(['--datadir', '/orca-data'])
  })

  it('usa payload.fileName (com extensão) no arquivo local, mesmo com chave de storage opaca', async () => {
    const { deps, files, runs, uploads } = setup({}, { 'Peça ção.gcode.3mf': slicedZip })
    const j = { ...job, payload: { ...job.payload, inputPath: 'user1/job1/input.stl', fileName: 'Peça ção.stl' } }
    const r = await handleSlice(j, deps)
    expect(files.get(join('/tmp/printhub-XYZ', 'Peça ção.stl'))).toBeDefined()
    expect((runs[0].cmd as { args: string[] }).args[0]).toBe(join('/tmp/printhub-XYZ', 'Peça ção.stl'))
    expect(r.outputName).toBe('Peça ção.gcode.3mf')
    expect(uploads[0][0]).toBe('user1/job1/output.gcode.3mf')
  })

  it('perfil inexistente falha com mensagem clara e limpa o tmp', async () => {
    const { deps, removedDirs, runs } = setup()
    const bad = { ...job, payload: { ...job.payload, process: 'Inexistente' } }
    await expect(handleSlice(bad, deps)).rejects.toThrow('Perfil "Inexistente" não encontrado neste agente')
    expect(runs).toHaveLength(0)
    expect(removedDirs).toHaveLength(1)
  })

  it('fatiador não configurado', async () => {
    const { deps } = setup()
    const bad = { ...job, payload: { ...job.payload, slicer: 'orca-flashforge' } }
    await expect(handleSlice(bad, deps)).rejects.toThrow('não está configurado neste agente')
  })

  it('código diferente de zero inclui o log', async () => {
    const { deps, uploads } = setup({ code: 2, log: ['erro x', 'erro y'] })
    await expect(handleSlice(job, deps)).rejects.toThrow('código 2).\nerro x\nerro y')
    expect(uploads).toHaveLength(0)
  })

  it('timeout e cancelamento', async () => {
    await expect(handleSlice(job, setup({ code: -1, timedOut: true }).deps)).rejects.toThrow('15 minutos')
    await expect(handleSlice(job, setup({ code: -1, aborted: true }).deps)).rejects.toThrow('cancelado')
  })

  it('saída sem G-code', async () => {
    await expect(handleSlice(job, setup({}, {}).deps)).rejects.toThrow('sem gerar o G-code')
  })

  it('payload inválido', async () => {
    const { deps } = setup()
    await expect(handleSlice({ ...job, payload: {} }, deps)).rejects.toThrow('Trabalho inválido')
  })

  describe('trabalho da mesa (inputs)', () => {
    const multiJob = (inputs: unknown): JobRow => ({
      ...job,
      requires: 'slice-multi:orca',
      payload: { ...job.payload, inputs },
    })
    const inputs = [
      { path: 'user1/job1/input-0.stl', fileName: 'a/peca.stl', copies: 2 },
      { path: 'user1/job1/input-1.stl', fileName: 'outra.stl', copies: 1 },
    ]
    const plateOut = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`plate_${i + 1}.gcode`, strToU8('; x\n')]))

    it('baixa cada entrada, repete as cópias, usa os flags da mesa e limpa todos os caminhos', async () => {
      const { deps, files, runs } = setup()
      const downloads: string[] = []
      deps.cloud.download = async (p: string) => {
        downloads.push(p)
        return Buffer.from('STL')
      }
      const r = await handleSlice(multiJob(inputs), deps)
      expect(downloads).toEqual(['user1/job1/input-0.stl', 'user1/job1/input-1.stl'])
      expect(files.has(join('/tmp/printhub-XYZ', '0-peca.stl'))).toBe(true)
      expect(files.has(join('/tmp/printhub-XYZ', '1-outra.stl'))).toBe(true)
      const cmd = runs[0].cmd as { args: string[] }
      const P0 = join('/tmp/printhub-XYZ', '0-peca.stl')
      const P1 = join('/tmp/printhub-XYZ', '1-outra.stl')
      expect(cmd.args).toEqual([
        P0, P0, P1,
        '--load-settings', '/p/machine/n4.json;/p/process/020.json',
        '--load-filaments', '/p/filament/pla.json',
        '--slice', '0',
        '--export-3mf', 'peca-mesa.gcode.3mf',
        '--outputdir', join('/tmp/printhub-XYZ', 'out'),
        '--arrange', '1', '--allow-rotations',
      ])
      expect(r.cleanup).toEqual(['user1/job1/input-0.stl', 'user1/job1/input-1.stl'])
    })

    it.each([
      ['sem entradas', []],
      ['copies 0', [{ path: 'p', fileName: 'a.stl', copies: 0 }]],
      ['copies 101', [{ path: 'p', fileName: 'a.stl', copies: 101 }]],
      ['copies 1.5', [{ path: 'p', fileName: 'a.stl', copies: 1.5 }]],
      ['caminho vazio', [{ path: '', fileName: 'a.stl', copies: 1 }]],
      ['mais de 200 peças', [100, 100, 1].map((c, i) => ({ path: `p${i}`, fileName: 'a.stl', copies: c }))],
      ['mais de 50 entradas', Array.from({ length: 51 }, (_, i) => ({ path: `p${i}`, fileName: 'a.stl', copies: 1 }))],
    ])('rejeita payload inválido: %s', async (_n, bad) => {
      const { deps, runs } = setup()
      await expect(handleSlice(multiJob(bad), deps)).rejects.toThrow(/Trabalho inválido/)
      expect(runs).toHaveLength(0)
    })

    it.each([-50, 4294967246, -52, 4294967244])('código %s vira nao-cabe', async (code) => {
      const { deps } = setup({ code, log: ['No object is fully inside the print volume'] }, {})
      await expect(handleSlice(multiJob(inputs), deps)).rejects.toThrow(/^nao-cabe: As peças não cabem numa mesa da impressora\./)
    })

    it('outro código de erro continua sendo erro comum', async () => {
      const { deps } = setup({ code: 1 }, {})
      await expect(handleSlice(multiJob(inputs), deps)).rejects.toThrow(/código 1/)
    })

    it('código 0 com duas placas vira nao-cabe e não sobe nada', async () => {
      const { deps, uploads } = setup({}, plateOut(2))
      await expect(handleSlice(multiJob(inputs), deps)).rejects.toThrow(
        'nao-cabe: As peças não cabem todas numa mesa (o fatiador precisou de 2 mesas).',
      )
      expect(uploads).toHaveLength(0)
    })

    it('código 0 com uma placa é sucesso', async () => {
      const { deps, uploads } = setup({}, { 'plate_1.gcode': strToU8('; estimated printing time (normal mode) = 1h 0m 0s\n') })
      const r = await handleSlice(multiJob(inputs), deps)
      expect(r.outputName).toBe('plate_1.gcode')
      expect(uploads).toHaveLength(1)
    })

    it('trabalho de um arquivo ignora o código -50 da regra da mesa', async () => {
      const { deps } = setup({ code: -50 }, {})
      await expect(handleSlice(job, deps)).rejects.toThrow(/código -50/)
    })
  })
})
