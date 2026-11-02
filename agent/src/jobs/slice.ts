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

export interface SliceInput {
  path: string
  fileName: string
  copies: number
}

const MAX_INPUTS = 50
const MAX_COPIES = 100
const MAX_PIECES = 200
const NAO_CABE = 'nao-cabe: '

export interface SlicePayload {
  slicer: SlicerKind
  inputPath: string
  fileName: string
  /** Trabalho da mesa: várias entradas, cada uma com cópias. */
  inputs?: SliceInput[]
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
  let inputs: SliceInput[] | undefined
  if (p.inputs !== undefined) {
    if (!Array.isArray(p.inputs) || p.inputs.length < 1 || p.inputs.length > MAX_INPUTS)
      throw new Error(`Trabalho inválido: "inputs" deve ter de 1 a ${MAX_INPUTS} arquivos.`)
    let pieces = 0
    inputs = (p.inputs as unknown[]).map((raw) => {
      const i = (raw ?? {}) as Record<string, unknown>
      if (typeof i.path !== 'string' || i.path === '' || typeof i.fileName !== 'string' || i.fileName === '')
        throw new Error('Trabalho inválido: cada arquivo precisa de "path" e "fileName".')
      const copies = i.copies
      if (typeof copies !== 'number' || !Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES)
        throw new Error(`Trabalho inválido: "copies" deve ser um inteiro de 1 a ${MAX_COPIES}.`)
      pieces += copies
      return { path: i.path, fileName: i.fileName, copies }
    })
    if (pieces > MAX_PIECES) throw new Error(`Trabalho inválido: no máximo ${MAX_PIECES} peças no total.`)
  }
  return {
    slicer: p.slicer,
    inputPath: inputs ? inputs[0].path : text('inputPath'),
    fileName: inputs ? inputs[0].fileName : text('fileName'),
    inputs,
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
    const table = payload.inputs !== undefined
    const inputName = basename(payload.fileName)
    let input: string | string[]
    if (payload.inputs) {
      const list: string[] = []
      for (const [n, inp] of payload.inputs.entries()) {
        const target = join(tmp, `${n}-${basename(inp.fileName)}`)
        await fs.writeFile(target, await deps.cloud.download(inp.path))
        for (let c = 0; c < inp.copies; c++) list.push(target)
      }
      input = list
    } else {
      input = join(tmp, inputName)
      await fs.writeFile(input, await deps.cloud.download(payload.inputPath))
    }

    const profiles = await scan(slicer.profilesDir)
    const machine = findPreset(profiles.machine, payload.machine)
    const proc = findPreset(profiles.process, payload.process)
    const filaments = payload.filaments.map((n) => findPreset(profiles.filament, n))

    const outDir = join(tmp, 'out')
    await fs.mkdir(outDir)
    const baseStem = basename(inputName, extname(inputName)).replace(/\.gcode$/i, '')
    const stem = table ? `${baseStem}-mesa` : baseStem
    const cmd = slicerCommand(payload.slicer, {
      exe: slicer.exe,
      dataDir: slicer.dataDir,
      input,
      machine: machine.file,
      process: proc.file,
      filaments: filaments.map((f) => f.file),
      outDir,
      outName: `${stem}.gcode.3mf`,
      table,
    })

    const result = await run(cmd, { timeoutMs: deps.timeoutMs ?? SLICE_TIMEOUT_MS, signal: deps.signal })
    if (result.aborted) throw new Error('Trabalho cancelado.')
    if (result.timedOut) throw withLog('O fatiador demorou mais de 15 minutos e foi interrompido.', result.log)
    if (table && ((result.code | 0) === -50 || (result.code | 0) === -52)) {
      const hint = result.log.find((l) => /No object is fully inside the print volume|Nothing to be sliced/.test(l))
      throw new Error(`${NAO_CABE}As peças não cabem numa mesa da impressora.${hint ? `
${hint}` : ''}`)
    }
    if (result.code !== 0) throw withLog(`O fatiador terminou com erro (código ${result.code}).`, result.log)

    const produced = await fs.readdir(outDir)
    if (table) {
      const plates = produced.filter((f) => /^plate_\d+\.gcode$/i.test(f)).length
      if (plates > 1)
        throw new Error(`${NAO_CABE}As peças não cabem todas numa mesa (o fatiador precisou de ${plates} mesas).`)
    }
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
    return { parsed, outputPath, outputName, cleanup: payload.inputs ? payload.inputs.map((i) => i.path) : [payload.inputPath], log: result.log }
  } finally {
    await fs.rm(tmp).catch(() => {})
  }
}
