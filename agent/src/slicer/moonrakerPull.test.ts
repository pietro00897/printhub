import { describe, expect, it, vi } from 'vitest'
import type { RemoteFile } from '../printers/driver'
import { createMoonrakerPuller, type PullPrinter, type PullFs } from './moonrakerPull'
import type { IngestInput, ProcessStatus } from './watch'

const NOW = new Date('2026-12-01T12:00:00Z')
const nowS = NOW.getTime() / 1000
const DAY = 86400

function memFs(initial?: string): PullFs & { data: string | null } {
  const f = {
    data: initial ?? null,
    readFile: async () => {
      if (f.data === null) throw new Error('ENOENT')
      return f.data
    },
    writeFile: async (_p: string, d: string) => {
      f.data = d
    },
    mkdir: async () => {},
  }
  return f
}

function setup(opts: { files?: RemoteFile[]; state?: string; maxBytes?: number } = {}) {
  let files = opts.files ?? []
  const ingested: IngestInput[] = []
  const downloads: string[] = []
  const fs = memFs(opts.state)
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
  let listError: Error | null = null
  let downloadError: ((p: string) => Error | null) | null = null
  let status: (i: IngestInput) => ProcessStatus = () => 'processed'
  const driver: PullPrinter['driver'] = {
    listFiles: async () => {
      if (listError) throw listError
      return files
    },
    downloadFile: async (p) => {
      downloads.push(p)
      const e = downloadError?.(p)
      if (e) throw e
      return Buffer.from('conteudo ' + p)
    },
  }
  const puller = createMoonrakerPuller({
    printers: [{ printerId: 'neptune-1', driver }],
    stateFile: 'S:/moonraker-pull.json',
    ingest: async (i) => {
      ingested.push(i)
      return status(i)
    },
    log,
    fs,
    now: () => NOW,
    maxBytes: opts.maxBytes,
  })
  return {
    puller,
    ingested,
    downloads,
    fs,
    log,
    setFiles: (f: RemoteFile[]) => (files = f),
    failList: (e: Error | null) => (listError = e),
    failDownload: (fn: ((p: string) => Error | null) | null) => (downloadError = fn),
    setStatus: (fn: (i: IngestInput) => ProcessStatus) => (status = fn),
  }
}

const f = (path: string, ageDays: number, size = 1000): RemoteFile => ({ path, modified: nowS - ageDays * DAY, size })

describe('moonrakerPull', () => {
  it('primeira rodada: só os últimos 7 dias, no máximo 20 (os mais novos), do mais antigo ao mais novo', async () => {
    const many = Array.from({ length: 25 }, (_, i) => f('p' + i + '.gcode', 6 - i * 0.2)) // p0 = 6 dias ... p24 = o mais novo
    const t = setup({ files: [f('velho.gcode', 8), ...many] })
    await t.puller.pullOnce()
    expect(t.ingested).toHaveLength(20)
    expect(t.ingested.map((i) => i.name)).not.toContain('velho.gcode')
    expect(t.ingested[0].name).toBe('p5.gcode') // os 20 mais novos: p5..p24
    expect(t.ingested[19].name).toBe('p24.gcode')
    expect(t.ingested.every((i) => i.source === 'moonraker' && i.printerModel === 'neptune-1')).toBe(true)
  })

  it('passa nome sem pasta, projeto sem extensão e a fonte; só .gcode', async () => {
    const t = setup({ files: [f('suportes/Suporte (v2).gcode', 1), f('notas.txt', 1), f('Modelo.GCODE', 2), f('x.3mf', 1)] })
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => [i.name, i.projectName])).toEqual([
      ['Modelo.GCODE', 'Modelo'],
      ['Suporte (v2).gcode', 'Suporte (v2)'],
    ])
    expect(t.downloads).toEqual(['Modelo.GCODE', 'suportes/Suporte (v2).gcode'])
    expect(t.ingested[0].buf.toString()).toBe('conteudo Modelo.GCODE')
  })

  it('ignora arquivo acima de 50 MB sem baixar', async () => {
    const t = setup({ files: [f('grande.gcode', 1, 60 * 1048576), f('ok.gcode', 1)] })
    await t.puller.pullOnce()
    expect(t.downloads).toEqual(['ok.gcode'])
  })

  it('depois da primeira, só os modified maiores que o último visto, e persiste', async () => {
    const t = setup({ files: [f('a.gcode', 2), f('b.gcode', 1)] })
    await t.puller.pullOnce()
    expect(t.ingested).toHaveLength(2)
    expect(JSON.parse(t.fs.data!)).toEqual({ 'neptune-1': nowS - DAY })
    await t.puller.pullOnce()
    expect(t.ingested).toHaveLength(2) // nada novo
    t.setFiles([f('a.gcode', 2), f('b.gcode', 1), f('c.gcode', 0.5), f('d.gcode', 30)])
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => i.name)).toEqual(['a.gcode', 'b.gcode', 'c.gcode'])
  })

  it('o último visto sobrevive a reiniciar o agente (arquivo em disco)', async () => {
    const t = setup({ files: [f('a.gcode', 2), f('b.gcode', 0.1)], state: JSON.stringify({ 'neptune-1': nowS - DAY }) })
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => i.name)).toEqual(['b.gcode'])
  })

  it('arquivo de estado corrompido volta à primeira rodada', async () => {
    const t = setup({ files: [f('a.gcode', 2), f('velho.gcode', 20)], state: '{lixo' })
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => i.name)).toEqual(['a.gcode'])
  })

  it('erro de rede ao listar: loga uma vez, não lança e tenta na rodada seguinte', async () => {
    const t = setup({ files: [f('a.gcode', 1)] })
    t.failList(new Error('Impressora sem resposta.'))
    await expect(t.puller.pullOnce()).resolves.toBeUndefined()
    await t.puller.pullOnce()
    expect(t.log.warn).toHaveBeenCalledTimes(1) // sem repetir a cada rodada
    expect(t.ingested).toHaveLength(0)
    t.failList(null)
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => i.name)).toEqual(['a.gcode'])
  })

  it('falha no download: não avança além do arquivo e repete na próxima rodada', async () => {
    const t = setup({ files: [f('a.gcode', 3), f('b.gcode', 2), f('c.gcode', 1)] })
    t.failDownload((p) => (p === 'b.gcode' ? new Error('Impressora sem resposta.') : null))
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => i.name)).toEqual(['a.gcode'])
    t.failDownload(null)
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => i.name)).toEqual(['a.gcode', 'b.gcode', 'c.gcode'])
  })

  it('erro lançado pelo ingest é tratado como falha: log, sem lançar, repete depois', async () => {
    const t = setup({ files: [f('a.gcode', 1)] })
    t.setStatus(() => {
      throw new Error('disco cheio')
    })
    await expect(t.puller.pullOnce()).resolves.toBeUndefined()
    expect(t.log.warn).toHaveBeenCalled()
    t.setStatus(() => 'processed')
    await t.puller.pullOnce()
    expect(t.ingested).toHaveLength(2) // a primeira tentativa + a repetição
  })

  it('duplicata e ignorado avançam o marcador sem repetir', async () => {
    const t = setup({ files: [f('a.gcode', 2), f('b.gcode', 1)] })
    t.setStatus((i) => (i.name === 'a.gcode' ? 'duplicate' : 'ignored'))
    await t.puller.pullOnce()
    await t.puller.pullOnce()
    expect(t.ingested).toHaveLength(2)
  })

  it('impressora sem listFiles/downloadFile é ignorada em silêncio', async () => {
    const p = createMoonrakerPuller({
      printers: [{ printerId: 'x', driver: {} }],
      stateFile: 's',
      ingest: async () => 'processed',
      log: { info() {}, warn() {}, error() {} },
      fs: memFs(),
      now: () => NOW,
    })
    await expect(p.pullOnce()).resolves.toBeUndefined()
  })

  it('start roda já e a cada 2 min; stop para e espera', async () => {
    vi.useFakeTimers()
    try {
      const t = setup({ files: [f('a.gcode', 1)] })
      t.puller.start()
      await vi.advanceTimersByTimeAsync(0)
      expect(t.ingested).toHaveLength(1)
      t.setFiles([f('a.gcode', 1), { path: 'b.gcode', modified: nowS, size: 10 }])
      await vi.advanceTimersByTimeAsync(2 * 60_000)
      expect(t.ingested).toHaveLength(2)
      await t.puller.stop()
      t.setFiles([{ path: 'c.gcode', modified: nowS + 10, size: 10 }])
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(t.ingested).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('arquivo que falha sempre: desiste na 3a rodada, avisa e libera os mais novos', async () => {
    const t = setup({ files: [f('ruim.gcode', 2), f('novo.gcode', 1)], state: JSON.stringify({ 'neptune-1': nowS - 3 * DAY }) })
    t.failDownload((p) => (p === 'ruim.gcode' ? new Error('corrompido') : null))
    await t.puller.pullOnce()
    await t.puller.pullOnce()
    expect(t.ingested).toHaveLength(0)
    await t.puller.pullOnce()
    expect(t.log.warn.mock.calls.map((c) => String(c[0])).join(' ')).toMatch(/desisti de ruim\.gcode/)
    expect(t.ingested.map((i) => i.name)).toEqual(['novo.gcode']) // segue para o mais novo na mesma rodada
    await t.puller.pullOnce()
    expect(t.downloads.filter((d) => d === 'ruim.gcode')).toHaveLength(3) // não tenta mais
  })

  it('contagem de falhas é persistida e zerada quando o arquivo passa', async () => {
    const t = setup({ files: [f('a.gcode', 2)], state: JSON.stringify({ 'neptune-1': nowS - 3 * DAY }) })
    let bad = true
    t.failDownload(() => (bad ? new Error('x') : null))
    await t.puller.pullOnce()
    await t.puller.pullOnce()
    expect(Object.keys(JSON.parse(t.fs.data!))).toContain(`fail:neptune-1|a.gcode|${nowS - 2 * DAY}`)
    bad = false
    await t.puller.pullOnce()
    expect(t.ingested.map((i) => i.name)).toEqual(['a.gcode'])
    expect(Object.keys(JSON.parse(t.fs.data!)).filter((k) => k.startsWith('fail:'))).toEqual([])
  })
})
