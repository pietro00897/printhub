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
  slicers: { orca: { exe: '/o/orca', profilesDir: '/p' } },
  market: { amazon: false, shopee: false, browser: 'chromium' },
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
    readdir: async (p) => [...files.keys()].filter((k) => k.startsWith(`${p}/`)).map((k) => k.slice(p.length + 1)),
    rm: async (p) => {
      removedDirs.push(p)
    },
  }
  const uploads: Array<[string, number, string]> = []
  const removed: string[][] = []
  const runs: Array<{ cmd: unknown; opts: unknown }> = []
  const deps: SliceDeps = {
    cloud: {
      download: async () => Buffer.from('STL'),
      upload: async (p, d, t) => {
        uploads.push([p, d.byteLength, t])
      },
      removeFiles: async (paths) => {
        removed.push(paths)
      },
    },
    config,
    fs,
    tmpRoot: '/tmp',
    scanProfiles: async () => profiles,
    run: async (cmd, opts) => {
      runs.push({ cmd, opts })
      const out = (cmd.args[cmd.args.indexOf('--outputdir') + 1])
      for (const [name, data] of Object.entries(outputs)) files.set(`${out}/${name}`, data)
      return { code: 0, log: ['ok'], timedOut: false, aborted: false, ...runResult }
    },
  }
  return { deps, files, uploads, removed, removedDirs, runs }
}

describe('handleSlice', () => {
  beforeAll(() => installDomShim())

  it('baixa, fatia, lê, sobe a saída e apaga a entrada', async () => {
    const { deps, files, uploads, removed, removedDirs, runs } = setup()
    const r = await handleSlice(job, deps)
    expect(files.get('/tmp/printhub-XYZ/peca.stl')).toEqual(Buffer.from('STL'))
    const cmd = runs[0].cmd as { file: string; args: string[] }
    expect(cmd.file).toBe('/o/orca')
    expect(cmd.args).toEqual([
      '/tmp/printhub-XYZ/peca.stl',
      '--load-settings', '/p/machine/n4.json;/p/process/020.json',
      '--load-filaments', '/p/filament/pla.json',
      '--slice', '0',
      '--export-3mf', 'peca.gcode.3mf',
      '--outputdir', '/tmp/printhub-XYZ/out',
    ])
    expect((runs[0].opts as { timeoutMs: number }).timeoutMs).toBe(15 * 60 * 1000)
    expect(r.outputPath).toBe('user1/job1/peca.gcode.3mf')
    expect(r.outputName).toBe('peca.gcode.3mf')
    expect(r.log).toEqual(['ok'])
    expect(r.parsed.hours).toBeCloseTo(1)
    expect(r.parsed.materials).toEqual([{ grams: 20, type: 'PLA', colorHex: '#00FF00' }])
    expect(r.parsed.printerModel).toBe('Neptune 4 Pro')
    expect(uploads).toEqual([['user1/job1/peca.gcode.3mf', slicedZip.byteLength, 'application/octet-stream']])
    expect(removed).toEqual([['user1/job1/peca.stl']])
    expect(removedDirs).toEqual(['/tmp/printhub-XYZ'])
  })

  it('aceita saída .gcode quando não há .gcode.3mf', async () => {
    const { deps } = setup({}, { 'peca.gcode': strToU8('; estimated printing time (normal mode) = 1h 0m 0s\n') })
    const r = await handleSlice(job, deps)
    expect(r.outputName).toBe('peca.gcode')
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

  it('código diferente de zero inclui o log e não apaga a entrada', async () => {
    const { deps, removed } = setup({ code: 2, log: ['erro x', 'erro y'] })
    await expect(handleSlice(job, deps)).rejects.toThrow('código 2).\nerro x\nerro y')
    expect(removed).toHaveLength(0)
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
})
