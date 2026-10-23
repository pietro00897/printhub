import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createFlashforgeReadonlyDriver } from './flashforgeReadonly'

const fixture = readFileSync(new URL('./__fixtures__/ad5x-tcp-3.1.7.txt', import.meta.url), 'utf8')
const [, m27, m119, m105] = fixture.trim().split(/\r?\n\r?\n/).map((b) => b.replace(/\r?\n/g, '\r\n') + '\r\n')
const replies: Record<string, string> = { M27: m27, M119: m119, M105: m105 }

function mk(status: string) {
  return `MachineStatus: ${status}
MoveMode: X
LED: 1
CurrentFile: a.3mf
ok
`
}

function setup(over: Record<string, string | Error> = {}) {
  const calls: string[] = []
  const query = vi.fn(async (cmd: string) => {
    calls.push(cmd)
    const r = over[cmd] ?? replies[cmd]
    if (r instanceof Error) throw r
    return r
  })
  return { calls, query }
}

describe('status', () => {
  it('consulta M119, M27 e M105 em série e monta o status', async () => {
    const { calls, query } = setup()
    const d = createFlashforgeReadonlyDriver({ host: '10.0.0.5', query })
    expect(await d.status()).toEqual({
      state: 'printing',
      progress: 0.44,
      fileName: 'Pecorella_luminosa_Base Pecorella .3mf',
      elapsedS: null,
      remainingS: null,
      nozzle: 215.6,
      nozzleTarget: 215,
      bed: 45.1,
      bedTarget: 45,
      light: true,
      message: null,
    })
    expect(calls).toEqual(['M119', 'M27', 'M105'])
  })

  it('parada: sem progresso nem arquivo', async () => {
    const { query } = setup({ M119: 'MachineStatus: READY\r\nMoveMode: READY\r\nLED: 0\r\nCurrentFile: velho.3mf\r\nok\r\n', M27: 'SD printing byte 0/0\r\nLayer: 0/0\r\nok\r\n' })
    const s = await createFlashforgeReadonlyDriver({ host: 'h', query }).status()
    expect(s).toMatchObject({ state: 'idle', progress: 0, fileName: null, light: false })
  })

  it('pausada mantém progresso e arquivo', async () => {
    const { query } = setup({ M119: 'MachineStatus: PAUSED\r\nMoveMode: PAUSED\r\nLED: 1\r\nCurrentFile: a.3mf\r\nok\r\n' })
    expect(await createFlashforgeReadonlyDriver({ host: 'h', query }).status()).toMatchObject({ state: 'paused', progress: 0.44, fileName: 'a.3mf' })
  })

  it('terminada: finished, com arquivo e progresso 1', async () => {
    const { query } = setup({ M119: mk('BUILDING_COMPLETED') })
    expect(await createFlashforgeReadonlyDriver({ host: 'h', query }).status()).toMatchObject({ state: 'finished', progress: 1, fileName: 'a.3mf', message: null })
  })

  it('estado desconhecido: idle com mensagem', async () => {
    const { query } = setup({ M119: mk('XYZ') })
    expect(await createFlashforgeReadonlyDriver({ host: 'h', query }).status()).toMatchObject({ state: 'idle', progress: 0, fileName: null, message: 'Estado desconhecido da AD5X: XYZ' })
  })

  it('erro de rede propaga (o monitor trata como offline)', async () => {
    const { query } = setup({ M119: new Error('Impressora sem resposta.') })
    await expect(createFlashforgeReadonlyDriver({ host: 'h', query }).status()).rejects.toThrow('Impressora sem resposta.')
  })

  it('só pergunta comandos da lista branca', async () => {
    const { calls, query } = setup()
    const d = createFlashforgeReadonlyDriver({ host: 'h', query })
    await d.status()
    await d.status()
    expect(new Set(calls)).toEqual(new Set(['M119', 'M27', 'M105']))
  })
})

describe('somente leitura', () => {
  it('capabilities só tem camera e os controles lançam erro sem consultar a impressora', async () => {
    const { calls, query } = setup()
    const d = createFlashforgeReadonlyDriver({ host: 'h', query })
    expect(d.capabilities).toEqual(['camera'])
    const msg = 'A AD5X está em modo só leitura no PrintHub.'
    await expect(d.pause()).rejects.toThrow(msg)
    await expect(d.resume()).rejects.toThrow(msg)
    await expect(d.cancel()).rejects.toThrow(msg)
    await expect(d.upload(Buffer.from('x'), 'a.3mf', {})).rejects.toThrow(msg)
    await expect(d.setTemp('nozzle', 200)).rejects.toThrow(msg)
    await expect(d.setLight(true)).rejects.toThrow(msg)
    await expect(d.home(['x'])).rejects.toThrow(msg)
    await expect(d.jog('x', 1)).rejects.toThrow(msg)
    expect(await d.fileGrams('a.3mf')).toBeNull()
    expect(calls).toEqual([])
  })
})

describe('câmera', () => {
  it('URL do stream na porta 8080 (ou a configurada)', () => {
    expect(createFlashforgeReadonlyDriver({ host: '10.0.0.5' }).cameraStreamUrl()).toBe('http://10.0.0.5:8080/?action=stream')
    expect(createFlashforgeReadonlyDriver({ host: '10.0.0.5', cameraPort: 8081 }).cameraStreamUrl()).toBe('http://10.0.0.5:8081/?action=stream')
  })

  it('snapshot lê o primeiro JPEG do stream', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9])
    const fetchFn = vi.fn(async () => new Response(Buffer.concat([Buffer.from('--b\r\n\r\n'), jpeg, Buffer.from('\r\n--b')]))) as unknown as typeof fetch
    const d = createFlashforgeReadonlyDriver({ host: '10.0.0.5', fetch: fetchFn })
    expect((await d.snapshot())!.equals(jpeg)).toBe(true)
    expect(fetchFn).toHaveBeenCalledWith('http://10.0.0.5:8080/?action=stream', expect.anything())
  })

  it('snapshot sem resposta -> null', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('x')
    }) as unknown as typeof fetch
    expect(await createFlashforgeReadonlyDriver({ host: 'h', fetch: fetchFn }).snapshot()).toBeNull()
  })
})

describe('limite de consultas', () => {
  function limited(over: Record<string, string | Error> = {}) {
    const t = setup(over)
    let clock = 1000
    const d = createFlashforgeReadonlyDriver({ host: 'h', query: t.query, minIntervalMs: 5000, now: () => clock })
    return { ...t, d, tick: (ms: number) => (clock += ms) }
  }

  it('devolve o cache dentro do intervalo e consulta de novo depois', async () => {
    const t = limited()
    const a = await t.d.status()
    t.tick(2000)
    expect(await t.d.status()).toBe(a)
    expect(t.calls).toHaveLength(3)
    t.tick(3000)
    await t.d.status()
    expect(t.calls).toHaveLength(6)
  })

  it('chamadas concorrentes compartilham a mesma consulta', async () => {
    const t = limited()
    const [a, b] = await Promise.all([t.d.status(), t.d.status()])
    expect(a).toBe(b)
    expect(t.calls).toHaveLength(3)
  })

  it('erro não fica em cache', async () => {
    const t = limited({ M119: new Error('Impressora sem resposta.') })
    await expect(t.d.status()).rejects.toThrow()
    await expect(t.d.status()).rejects.toThrow()
    expect(t.calls).toEqual(['M119', 'M119'])
  })
})
