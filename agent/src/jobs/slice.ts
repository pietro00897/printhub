import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'
import { parseSlicedFile } from '../../../app/src/parser/parseSlicedFile'
import type { ParsedSlice } from '../../../app/src/parser/types'
import type { Cloud, JobRow } from '../cloud'
import type { AgentConfig, SlicerKind } from '../config'
import { slicerCommand, type SlicerCommand } from '../slicer/command'
import { findPreset, scanProfiles, type Profiles } from '../slicer/profiles'
import { runSlicer, type RunOptions, type RunResult } from '../slicer/run'

export interface SliceFs {
  mkdtemp(prefix: string): Promise<string>
  mkdir(path: string): Promise<void>
  writeFile(path: string, data: Buffer): Promise<void>
  readFile(path: string): Promise<Buffer>
  readdir(path: string): Promise<string[]>
  rm(path: string): Promise<void>
}

export interface SliceDeps {
  cloud: Pick<Cloud, 'download' | 'upload'>
  config: AgentConfig
  fs?: SliceFs
  tmpRoot?: string
  scanProfiles?: (dir: string) => Promise<Profiles>
  run?: (cmd: SlicerCommand, opts: RunOptions) => Promise<RunResult>
  parse?: (file: File) => Promise<ParsedSlice>
  signal?: AbortSignal
  timeoutMs?: number
}

export interface SliceResult {
  parsed: ParsedSlice
  outputPath: string
  outputName: string
  /** Arquivos da nuvem a apagar depois que o resultado for registrado (a entrada). */
  cleanup: string[]
  log: string[]
}

export interface SlicePayload {
  slicer: SlicerKind
  inputPath: string
  fileName: string
  machine: string
  process: string
  filaments: string[]
}

const SLICE_TIMEOUT_MS = 15 * 60 * 1000

const defaultFs: SliceFs = {
  mkdtemp: (prefix) => mkdtemp(prefix),
  mkdir: async (p) => {
    await mkdir(p, { recursive: true })
  },
  writeFile: (p, d) => writeFile(p, d),
  readFile: (p) => readFile(p),
  readdir: (p) => readdir(p),
  rm: (p) => rm(p, { recursive: true, force: true }),
}

function readPayload(job: JobRow): SlicePayload {
  const p = job.payload
  const text = (k: string): string => {
    const v = p[k]
    if (typeof v !== 'string' || v === '') throw new Error(`Trabalho inválido: falta "${k}".`)
    return v
  }
  if (p.slicer !== 'orca' && p.slicer !== 'orca-flashforge') throw new Error('Trabalho inválido: fatiador desconhecido.')
  const filaments = Array.isArray(p.filaments) ? p.filaments.filter((f): f is string => typeof f === 'string') : []
  return {
    slicer: p.slicer,
    inputPath: text('inputPath'),
    fileName: text('fileName'),
    machine: text('machine'),
    process: text('process'),
    filaments,
  }
}

function withLog(message: string, log: string[]): Error {
  return new Error(log.length > 0 ? `${message}\n${log.join('\n')}` : message)
}

export async function handleSlice(job: JobRow, deps: SliceDeps): Promise<SliceResult> {
  const payload = readPayload(job)
  const slicer = deps.config.slicers[payload.slicer]
  if (!slicer) throw new Error(`O fatiador ${payload.slicer} não está configurado neste agente.`)

  const fs = deps.fs ?? defaultFs
  const scan = deps.scanProfiles ?? ((dir: string) => scanProfiles(dir))
  const run = deps.run ?? runSlicer
  const parse = deps.parse ?? parseSlicedFile

  const tmp = await fs.mkdtemp(join(deps.tmpRoot ?? tmpdir(), 'printhub-'))
  try {
    const inputName = basename(payload.fileName)
    const input = join(tmp, inputName)
    await fs.writeFile(input, await deps.cloud.download(payload.inputPath))

    const profiles = await scan(slicer.profilesDir)
    const machine = findPreset(profiles.machine, payload.machine)
    const proc = findPreset(profiles.process, payload.process)
    const filaments = payload.filaments.map((n) => findPreset(profiles.filament, n))

    const outDir = join(tmp, 'out')
    await fs.mkdir(outDir)
    const stem = basename(inputName, extname(inputName)).replace(/\.gcode$/i, '')
    const cmd = slicerCommand(payload.slicer, {
      exe: slicer.exe,
      input,
      machine: machine.file,
      process: proc.file,
      filaments: filaments.map((f) => f.file),
      outDir,
      outName: `${stem}.gcode.3mf`,
    })

    const result = await run(cmd, { timeoutMs: deps.timeoutMs ?? SLICE_TIMEOUT_MS, signal: deps.signal })
    if (result.aborted) throw new Error('Trabalho cancelado.')
    if (result.timedOut) throw withLog('O fatiador demorou mais de 15 minutos e foi interrompido.', result.log)
    if (result.code !== 0) throw withLog(`O fatiador terminou com erro (código ${result.code}).`, result.log)

    const produced = await fs.readdir(outDir)
    const outputName =
      produced.find((f) => f.toLowerCase().endsWith('.gcode.3mf')) ??
      produced.find((f) => f.toLowerCase().endsWith('.gcode'))
    if (!outputName) throw withLog('O fatiador terminou sem gerar o G-code.', result.log)

    const buf = await fs.readFile(join(outDir, outputName))
    const parsed = await parse(new File([new Uint8Array(buf)], outputName))
    // A chave no storage é sempre ASCII (`output.gcode.3mf`); o nome real segue em `outputName`.
    const outputPath = `${job.owner_id}/${job.id}/output.${outputName.toLowerCase().endsWith('.3mf') ? 'gcode.3mf' : 'gcode'}`
    await deps.cloud.upload(outputPath, buf, 'application/octet-stream')
    // A entrada só é apagada pelo loop depois que o `finish` der certo: se ele falhar, o job pode rodar de novo.
    return { parsed, outputPath, outputName, cleanup: [payload.inputPath], log: result.log }
  } finally {
    await fs.rm(tmp).catch(() => {})
  }
}
