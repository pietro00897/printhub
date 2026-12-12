import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WatchFolderConfig } from '../config'
import { installDomShim } from '../domShim'
import { parseSlicedFile } from '../../../app/src/parser/parseSlicedFile'
import { resolveRemoteFolders } from './remoteFolders'
import { createSlicedWatcher, defaultWatchFs, expandEnv, isCandidate, MAX_SLICED_BYTES, type WatcherDeps, type WatchFs } from './watch'

beforeAll(() => installDomShim())

function make3mf(grams: number, hours = 0.5): Buffer {
  const xml = `<?xml version="1.0"?><config><plate><metadata key="index" value="1"/><metadata key="prediction" value="${hours * 3600}"/>
<filament id="1" type="PLA" color="#161616" used_m="1" used_g="${grams}"/></plate></config>`
  return Buffer.from(
    zipSync({
      'Metadata/slice_info.config': strToU8(xml),
      'Metadata/project_settings.config': strToU8('{"printer_model":"Flashforge AD5X"}'),
      'Metadata/plate_1.gcode': strToU8(`; filament used [g] = ${grams}\n`),
    }),
  )
}

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
const fixture = async (n: string): Promise<Buffer> => readFile(join(__dirname, '__fixtures__', n))

let root: string
let copyDir: string
let log: { info: ReturnType<typeof vi.fn>; warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> }
let cloud: { uploadSliced: ReturnType<typeof vi.fn>; insertSlicedFile: ReturnType<typeof vi.fn> }
let clock: number
const watchers: Array<{ stop(): Promise<void> }> = []

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'printhub-ft4-'))
  copyDir = join(root, 'agente', 'fatiados')
  log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  cloud = {
    uploadSliced: vi.fn(async (name: string) => `user-1/${name}`),
    insertSlicedFile: vi.fn(async () => true),
  }
  clock = Date.UTC(2026, 10, 24, 12, 0, 0)
})

afterEach(async () => {
  for (const w of watchers.splice(0)) await w.stop()
  await rm(root, { recursive: true, force: true })
})

function flashFolder(dir: string, logDir: string | null = null): WatchFolderConfig {
  return { path: dir, source: 'flash-studio', recursive: false, extensions: ['.3mf'], logDir }
}

function build(folders: WatchFolderConfig[], over: Partial<WatcherDeps> = {}) {
  const w = createSlicedWatcher({
    folders,
    fs: { ...defaultWatchFs, watch: () => ({ close() {} }) },
    copyDir,
    cloud: cloud as never,
    log: log as never,
    env: {},
    sleep: async () => {},
    now: () => new Date(clock),
    ...over,
  })
  watchers.push(w)
  return w
}

async function put(dir: string, name: string, data: Buffer | string): Promise<string> {
  await mkdir(dir, { recursive: true })
  const p = join(dir, name)
  await writeFile(p, data)
  return p
}

async function bump(p: string): Promise<void> {
  const t = new Date(Date.now() + 5000 + Math.floor(Math.random() * 1_000_000))
  await utimes(p, t, t)
}

describe('expandEnv e isCandidate', () => {
  it('expande %VAR% (sem diferenciar maiúsculas) e devolve null se faltar variável', () => {
    expect(expandEnv('%TEMP%\\orca\\slice', { TEMP: 'C:\\T' })).toBe('C:\\T\\orca\\slice')
    expect(expandEnv('%temp%\\x', { TEMP: 'C:\\T' })).toBe('C:\\T\\x')
    expect(expandEnv('C:\\fixo', {})).toBe('C:\\fixo')
    expect(expandEnv('%APPDATA%\\x', { TEMP: 'C:\\T' })).toBeNull()
    expect(expandEnv('%A%\\%B%', { A: '1', B: '2' })).toBe('1\\2')
  })

  it('só aceita extensões da lista e ignora parciais', () => {
    const ext = ['.3mf', '.gcode']
    expect(isCandidate('9004.3mf', ext)).toBe(true)
    expect(isCandidate('.1234.1.gcode', ext)).toBe(true)
    expect(isCandidate('A.3MF', ext)).toBe(true)
    expect(isCandidate('a.3mf.tmp', ext)).toBe(false)
    expect(isCandidate('a.3mf.part', ext)).toBe(false)
    expect(isCandidate('a.3mf.download', ext)).toBe(false)
    expect(isCandidate('a.3mf~', ext)).toBe(false)
    expect(isCandidate('a.gx', ext)).toBe(false)
  })
})

describe('vigia de fatiados', () => {
  it('Flash Studio: copia, lê o log, envia com miniatura e registra', async () => {
    const slice = join(root, 'tmp', 'slice')
    const logDir = join(root, 'appdata', 'log')
    const data = make3mf(11.19, 0.53)
    await put(slice, '9004.3mf', data)
    await put(slice, '9004.png', 'PNG')
    await put(logDir, 'debug_2026-11-22_9004.log.0', await fixture('flashstudio-good.log'))
    const w = build([flashFolder(slice, logDir)])
    await w.scan()

    const h = sha(data)
    expect((await readFile(join(copyDir, `${h}.3mf`))).equals(data)).toBe(true)
    expect(await readFile(join(copyDir, `${h}.png`), 'utf8')).toBe('PNG')
    expect(cloud.uploadSliced).toHaveBeenCalledWith(`${h}.3mf`, expect.any(Buffer), 'application/octet-stream')
    expect(cloud.uploadSliced).toHaveBeenCalledWith(`${h}.png`, expect.any(Buffer), 'image/png')
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    expect(cloud.insertSlicedFile.mock.calls[0][0]).toMatchObject({
      source: 'flash-studio',
      file_name: '9004.3mf',
      project_name: 'Bia ajustado',
      storage_path: `user-1/${h}.3mf`,
      thumb_path: `user-1/${h}.png`,
      hours: 0.53,
      printer_model: 'Flashforge AD5X',
      sha256: h,
      size_bytes: data.length,
      materials: [expect.objectContaining({ grams: 11.19, type: 'PLA' })],
      ifs_slots: [
        { toolId: 0, slotId: 2, materialName: 'PLA', color: '#161616' },
        { toolId: 1, slotId: 4, materialName: 'PETG', color: '#A0A0A0FF' },
      ],
    })
    const msg = log.info.mock.calls.map((c) => c[0] as string).find((m) => m.startsWith('Fatiado novo'))
    expect(msg).toBe('Fatiado novo: 9004.3mf (Flash Studio, projeto Bia ajustado, 11,2 g, 0,53 h) enviado ao catálogo')
  })

  it('sem log legível, project_name e slots ficam nulos e o envio segue', async () => {
    const slice = join(root, 'slice')
    await put(slice, '9004.3mf', make3mf(5))
    await build([flashFolder(slice, join(root, 'nao-existe'))]).scan()
    expect(cloud.insertSlicedFile.mock.calls[0][0]).toMatchObject({ project_name: null, ifs_slots: null, thumb_path: null })
  })

  it('log de formato desconhecido não derruba nada', async () => {
    const slice = join(root, 'slice')
    const logDir = join(root, 'log')
    await put(slice, '9004.3mf', make3mf(5))
    await put(logDir, 'debug_x_9004.log.0', await fixture('flashstudio-unknown.log'))
    await build([flashFolder(slice, logDir)]).scan()
    expect(cloud.insertSlicedFile.mock.calls[0][0]).toMatchObject({ project_name: null, ifs_slots: null })
  })

  it('OrcaSlicer: vigia recursivo, aceita nome com ponto e não inventa project_name', async () => {
    const base = join(root, 'orcaslicer_model')
    const dir = join(base, 'Sat_Nov_22', '17_55_18#1234#1', 'Metadata')
    const gcode = await fixture('curto.gcode')
    await put(dir, '.1234.1.gcode', gcode)
    const w = build([{ path: base, source: 'orcaslicer', recursive: true, extensions: ['.gcode'], logDir: null }])
    await w.scan()
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    const row = cloud.insertSlicedFile.mock.calls[0][0]
    expect(row).toMatchObject({ source: 'orcaslicer', file_name: '.1234.1.gcode', project_name: null })
    expect(row.materials[0].grams).toBeCloseTo(128.97)
    expect(await readdir(copyDir)).toContain(`${sha(gcode)}.gcode`)
  })

  it('copia antes de ler: se o original some durante o parse, a leitura segue na cópia', async () => {
    const slice = join(root, 'slice')
    const data = make3mf(7)
    const src = await put(slice, '9004.3mf', data)
    const seen: string[] = []
    const parse = vi.fn(async (file: File) => {
      seen.push((await readdir(copyDir)).join(','))
      await rm(src) // o Flash Studio apaga no próximo envio
      return parseSlicedFile(file)
    })
    await build([flashFolder(slice)], { parse }).scan()
    expect(seen[0]).toContain(`${sha(data)}.3mf`)
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
  })

  it('arquivo que sumiu antes da cópia: log e segue', async () => {
    const slice = join(root, 'slice')
    const src = await put(slice, '9004.3mf', make3mf(7))
    const fs: WatchFs = {
      ...defaultWatchFs,
      copyFile: async (a, b) => {
        await rm(src)
        return defaultWatchFs.copyFile(a, b)
      },
    }
    await build([flashFolder(slice)], { fs }).scan()
    expect(cloud.insertSlicedFile).not.toHaveBeenCalled()
    expect(log.warn.mock.calls.some((c) => String(c[0]).includes('sumiu antes da cópia'))).toBe(true)
  })

  it('sobrescrita do <pid>.3mf: conteúdo novo gera entrada nova, igual não', async () => {
    const slice = join(root, 'slice')
    const a = make3mf(10)
    const b = make3mf(20)
    const p = await put(slice, '9004.3mf', a)
    const w = build([flashFolder(slice)])
    await w.scan()
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    await w.scan() // nada mudou
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)

    await writeFile(p, b)
    await bump(p)
    await w.scan()
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(2)
    expect(cloud.insertSlicedFile.mock.calls[1][0].sha256).toBe(sha(b))

    await writeFile(p, b) // mesmo conteúdo, mtime novo
    await bump(p)
    await w.scan()
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(2)
    expect((await readdir(copyDir)).filter((n) => n.endsWith('.3mf'))).toHaveLength(2)
    expect((await readdir(copyDir)).some((n) => n.startsWith('.copiando'))).toBe(false)
  })

  it('debounce: arquivo ainda crescendo não é processado; estável é', async () => {
    const slice = join(root, 'slice')
    const p = await put(slice, '9004.3mf', make3mf(3))
    let grow = true
    const sleep = async () => {
      if (grow) await appendFile(p, 'x')
    }
    const w = build([flashFolder(slice)], { sleep })
    await w.scan()
    expect(cloud.uploadSliced).not.toHaveBeenCalled()
    grow = false
    await w.scan()
    expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
  })

  it('arquivo vazio não é processado', async () => {
    const slice = join(root, 'slice')
    await put(slice, '9004.3mf', '')
    await build([flashFolder(slice)]).scan()
    expect(cloud.uploadSliced).not.toHaveBeenCalled()
  })

  it('ignora parciais, extensões fora da lista e diretórios', async () => {
    const slice = join(root, 'slice')
    const data = make3mf(1)
    await put(slice, 'a.3mf.tmp', data)
    await put(slice, 'b.3mf.part', data)
    await put(slice, 'c.3mf~', data)
    await put(slice, 'd.txt', data)
    await mkdir(join(slice, 'pasta.3mf'))
    await build([flashFolder(slice)]).scan()
    expect(cloud.uploadSliced).not.toHaveBeenCalled()
    expect(await readdir(copyDir).catch(() => [])).toEqual([])
  })

  it('3MF que não está fatiado não entra no catálogo', async () => {
    const slice = join(root, 'slice')
    await put(slice, 'x.3mf', Buffer.from(zipSync({ '3D/3dmodel.model': strToU8('<model/>') })))
    await build([flashFolder(slice)]).scan()
    expect(cloud.insertSlicedFile).not.toHaveBeenCalled()
    expect((await readdir(copyDir)).filter((n) => n.endsWith('.3mf'))).toEqual([])
  })

  describe('pasta e vigia', () => {
    it('pasta inexistente: avisa uma vez, não lança e passa a vigiar quando surge', async () => {
      const slice = join(root, 'ainda', 'nao', 'existe')
      const handle = { close: vi.fn() }
      const watch = vi.fn(() => handle)
      const fs: WatchFs = { ...defaultWatchFs, watch }
      const w = build([flashFolder(slice)], { fs })
      await expect(w.scan()).resolves.toBeUndefined()
      await w.scan()
      expect(watch).not.toHaveBeenCalled()
      expect(log.warn.mock.calls.filter((c) => String(c[0]).includes('ainda não existe'))).toHaveLength(1)

      await put(slice, '9004.3mf', make3mf(4))
      await w.scan()
      expect(watch).toHaveBeenCalledTimes(1)
      expect(watch.mock.calls[0]).toEqual([slice, false, expect.any(Function), expect.any(Function)])
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
      await w.stop()
      expect(handle.close).toHaveBeenCalled()
    })

    it('variável de ambiente ausente: pasta indisponível, com log, sem quebrar as outras', async () => {
      const ok = join(root, 'ok')
      await put(ok, '1.3mf', make3mf(2))
      const w = build(
        [
          { path: '%NAO_EXISTE%\\slice', source: 'folder', recursive: false, extensions: ['.3mf'], logDir: null },
          { path: '%BASE%', source: 'folder', recursive: false, extensions: ['.3mf'], logDir: null },
        ],
        { env: { BASE: ok } },
      )
      await w.scan()
      await w.scan()
      expect(log.warn.mock.calls.filter((c) => String(c[0]).includes('indisponível'))).toHaveLength(1)
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    })

    it('evento do fs.watch dispara o processamento sem esperar a varredura', async () => {
      const slice = join(root, 'slice')
      await mkdir(slice, { recursive: true })
      let emit: (n: string | null) => void = () => {}
      const fs: WatchFs = {
        ...defaultWatchFs,
        watch: (_p, _r, onEvent) => {
          emit = onEvent
          return { close() {} }
        },
      }
      const w = build([flashFolder(slice)], { fs })
      await w.scan() // abre o vigia (pasta vazia)
      await put(slice, '9004.3mf', make3mf(6))
      emit('9004.3mf')
      emit('lixo.tmp')
      emit(null)
      await w.idle()
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    })

    it('falha ao abrir o vigia não impede a varredura', async () => {
      const slice = join(root, 'slice')
      await put(slice, '9004.3mf', make3mf(6))
      const fs: WatchFs = {
        ...defaultWatchFs,
        watch: () => {
          throw new Error('sem recursive')
        },
      }
      await build([flashFolder(slice)], { fs }).scan()
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
      expect(log.warn).toHaveBeenCalled()
    })
  })

  it('arquivo acima do limite do bucket: não envia e avisa uma vez só', async () => {
    const slice = join(root, 'slice')
    await put(slice, '9004.3mf', make3mf(5))
    const w = build([flashFolder(slice)], { maxBytes: 100 })
    await w.scan()
    await w.scan()
    expect(cloud.uploadSliced).not.toHaveBeenCalled()
    expect(log.warn.mock.calls.filter((c) => String(c[0]).includes('acima do limite'))).toHaveLength(1)
    expect((await readdir(copyDir)).filter((n) => n.endsWith('.3mf') || n.startsWith('.copiando'))).toEqual([])
  })

  it('stop durante a checagem da pasta não abre o vigia', async () => {
    const slice = join(root, 'slice')
    await mkdir(slice, { recursive: true })
    const watch = vi.fn(() => ({ close() {} }))
    let w: ReturnType<typeof build>
    const fs: WatchFs = {
      ...defaultWatchFs,
      watch,
      stat: async (p) => {
        const r = await defaultWatchFs.stat(p)
        void w.stop()
        return r
      },
    }
    w = build([flashFolder(slice)], { fs })
    await w.scan()
    expect(watch).not.toHaveBeenCalled()
  })

  describe('nuvem', () => {
    it('conflito de (dono, sha256) é "já catalogado", não erro nem reenvio', async () => {
      const slice = join(root, 'slice')
      await put(slice, '9004.3mf', make3mf(8))
      cloud.insertSlicedFile.mockResolvedValue(false)
      const w = build([flashFolder(slice)])
      await w.scan()
      await w.scan()
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
      expect(log.warn).not.toHaveBeenCalled()
    })

    it('nuvem fora: guarda a cópia como pendente e reenvia na próxima varredura, sem duplicar', async () => {
      const slice = join(root, 'slice')
      const data = make3mf(9)
      await put(slice, '9004.3mf', data)
      cloud.uploadSliced.mockRejectedValue(new Error('sem rede'))
      const parse = vi.fn(parseSlicedFile)
      const w = build([flashFolder(slice)], { parse })
      await w.scan()
      expect(cloud.insertSlicedFile).not.toHaveBeenCalled()
      expect((await readdir(copyDir)).includes(`${sha(data)}.3mf`)).toBe(true)
      expect(log.warn.mock.calls.filter((c) => String(c[0]).includes('Não consegui enviar'))).toHaveLength(1)

      cloud.uploadSliced.mockImplementation(async (name: string) => `user-1/${name}`) // nuvem voltou
      await w.scan()
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
      await w.scan()
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
      expect(parse).toHaveBeenCalledTimes(1)
    })

    it('pendentes sobrevivem a reinício do agente (índice no disco)', async () => {
      const slice = join(root, 'slice')
      await put(slice, '9004.3mf', make3mf(9))
      cloud.insertSlicedFile.mockRejectedValue(new Error('fora'))
      await build([flashFolder(slice)]).scan()
      expect(cloud.insertSlicedFile.mock.calls.length).toBeGreaterThan(0)
      cloud.insertSlicedFile.mockReset()
      cloud.insertSlicedFile.mockResolvedValue(true)

      const parse = vi.fn(parseSlicedFile)
      await build([flashFolder(slice)], { parse }).scan() // processo novo
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
      expect(parse).not.toHaveBeenCalled()
    })
  })

  describe('limpeza e robustez', () => {
    it('apaga cópias enviadas há mais de 30 dias e mantém as recentes', async () => {
      const slice = join(root, 'slice')
      const old = make3mf(1)
      await put(slice, 'a.3mf', old)
      const w = build([flashFolder(slice)])
      await w.scan()
      clock += 20 * 86_400_000
      const recent = make3mf(2)
      await put(slice, 'b.3mf', recent)
      await w.scan()
      clock += 15 * 86_400_000 // a: 35 dias, b: 15 dias
      await w.scan()
      const names = await readdir(copyDir)
      expect(names).not.toContain(`${sha(old)}.3mf`)
      expect(names).toContain(`${sha(recent)}.3mf`)
    })

    it('erro no parse ou na nuvem não derruba o vigia nem as outras pastas', async () => {
      const a = join(root, 'a')
      const b = join(root, 'b')
      await put(a, '1.3mf', make3mf(1))
      await put(b, '2.3mf', make3mf(2))
      const parse = vi.fn(async (f: File) => {
        if (f.name === '1.3mf') throw new Error('parser quebrou')
        return parseSlicedFile(f)
      })
      cloud.insertSlicedFile.mockRejectedValue(new Error('500'))
      const w = build([flashFolder(a), flashFolder(b)], { parse })
      await expect(w.scan()).resolves.toBeUndefined()
      expect(parse).toHaveBeenCalledTimes(2)
      expect(cloud.insertSlicedFile).toHaveBeenCalled()
    })

    it('readdir que lança numa pasta não impede o resto', async () => {
      const a = join(root, 'a')
      const b = join(root, 'b')
      await mkdir(a, { recursive: true })
      await put(b, '2.3mf', make3mf(2))
      const fs: WatchFs = {
        ...defaultWatchFs,
        readdir: async (p) => {
          if (p === a) throw new Error('EPERM')
          return defaultWatchFs.readdir(p)
        },
      }
      await build([flashFolder(a), flashFolder(b)], { fs }).scan()
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    })

    it('start agenda varreduras e stop encerra tudo', async () => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
      try {
        const slice = join(root, 'slice')
        await mkdir(slice, { recursive: true })
        const handle = { close: vi.fn() }
        const fs: WatchFs = { ...defaultWatchFs, watch: () => handle }
        const w = build([flashFolder(slice)], { fs, scanIntervalMs: 1000 })
        w.start()
        await w.idle()
        await put(slice, '9004.3mf', make3mf(6))
        vi.advanceTimersByTime(1000)
        await w.idle()
        expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
        await w.stop()
        expect(handle.close).toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })
  })
  describe('ingestBuffer (arquivo em memória, ex.: Moonraker)', () => {
    it('cataloga com a fonte, o projeto e a impressora informados, e ignora duplicata', async () => {
      const gcode = await fixture('curto.gcode')
      const w = build([])
      expect(await w.ingestBuffer({ buf: gcode, name: 'Benchy.gcode', source: 'moonraker', projectName: 'Benchy', printerModel: 'neptune-1' })).toBe('processed')
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
      const row = cloud.insertSlicedFile.mock.calls[0][0]
      expect(row).toMatchObject({ source: 'moonraker', file_name: 'Benchy.gcode', project_name: 'Benchy', printer_model: 'neptune-1', sha256: sha(gcode), size_bytes: gcode.length })
      expect(row.materials[0].grams).toBeCloseTo(128.97)
      expect(await readdir(copyDir)).toContain(`${sha(gcode)}.gcode`)
      expect(await w.ingestBuffer({ buf: gcode, name: 'Outro nome.gcode', source: 'moonraker' })).toBe('duplicate')
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    })

    it('acima do limite não envia; o que não é fatiado fica de fora', async () => {
      const w = build([], { maxBytes: 100 })
      expect(await w.ingestBuffer({ buf: Buffer.alloc(200, 1), name: 'a.gcode', source: 'moonraker' })).toBe('ignored')
      const w2 = build([])
      expect(await w2.ingestBuffer({ buf: Buffer.from('nao e um zip'), name: 'b.3mf', source: 'moonraker' })).toBe('ignored')
      expect(cloud.uploadSliced).not.toHaveBeenCalled()
    })

    it('falha no envio vira pendente e o reenvio acontece na varredura', async () => {
      const gcode = await fixture('curto.gcode')
      cloud.uploadSliced.mockRejectedValueOnce(new Error('sem internet'))
      const w = build([])
      await w.ingestBuffer({ buf: gcode, name: 'c.gcode', source: 'moonraker' })
      expect(cloud.insertSlicedFile).not.toHaveBeenCalled()
      await w.scan()
      expect(cloud.insertSlicedFile).toHaveBeenCalledTimes(1)
    })
  })

  describe('pasta vinda da nuvem', () => {
    it('o limite de 50 MB do FT4 continua valendo, com a config remota no watcher', async () => {
      const out = resolveRemoteFolders([{ path: join(root, 'slice'), source: 'folder', maxBytes: 1e12 }], { platform: process.platform, env: {}, home: root })
      if (!out.ok) throw new Error(out.reason)
      const w = build(out.value.folders)
      expect(await w.ingestBuffer({ buf: Buffer.alloc(MAX_SLICED_BYTES + 1, 1), name: 'gigante.gcode', source: 'folder' })).toBe('ignored')
      expect(cloud.uploadSliced).not.toHaveBeenCalled()
    })
  })
})
