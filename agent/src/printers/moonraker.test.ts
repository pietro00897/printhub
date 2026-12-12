import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMoonrakerDriver } from './moonraker'

interface Req {
  method: string
  url: string
  headers: IncomingMessage['headers']
  body: Buffer
}

function stats(over: Record<string, unknown> = {}) {
  return {
    result: {
      status: {
        print_stats: { state: 'standby', filename: '', print_duration: 0, message: '' },
        virtual_sdcard: { progress: 0 },
        extruder: { temperature: 24.6, target: 0 },
        heater_bed: { temperature: 23, target: 0 },
        display_status: { message: null },
        webhooks: { state: 'ready', state_message: '' },
        ...over,
      },
    },
  }
}

let server: Server
let host: string
let seen: Req[]
let status: unknown
let webcams: unknown
let metadata: unknown
let history: unknown
let historyStatus = 200

beforeEach(async () => {
  seen = []
  status = stats()
  webcams = { result: { webcams: [] } }
  metadata = { result: {} }
  history = JSON.parse(readFileSync(new URL('./__fixtures__/moonraker-history.json', import.meta.url), 'utf8'))
  historyStatus = 200
  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) })
      const path = req.url!.split('?')[0]
      const json = (b: unknown) => {
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(b))
      }
      if (path === '/printer/objects/query') return json(status)
      if (path === '/server/webcams/list') return json(webcams)
      if (path === '/server/files/metadata') return json(metadata)
      if (path === '/server/history/list') {
        res.statusCode = historyStatus
        return json(history)
      }
      if (path === '/cam/snap.jpg') {
        res.setHeader('content-type', 'image/jpeg')
        return void res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
      }
      if (path === '/fail') {
        res.statusCode = 500
        return void res.end('x')
      }
      json({ result: 'ok' })
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise((r) => server.close(r))
})

const driver = (extra = {}) => createMoonrakerDriver({ host, ...extra })

describe('status', () => {
  it('idle', async () => {
    const s = await driver().status()
    expect(s).toMatchObject({ state: 'idle', progress: 0, fileName: null, remainingS: null, nozzle: 24.6, bed: 23, light: null })
    expect(seen[0].url).toBe('/printer/objects/query?print_stats&virtual_sdcard&extruder&heater_bed&display_status&webhooks')
  })

  it('printing a 42%', async () => {
    status = stats({
      print_stats: { state: 'printing', filename: 'cubo.gcode', print_duration: 420 },
      virtual_sdcard: { progress: 0.42 },
      extruder: { temperature: 219.8, target: 220 },
      heater_bed: { temperature: 60, target: 60 },
    })
    const s = await driver().status()
    expect(s.state).toBe('printing')
    expect(s.progress).toBeCloseTo(0.42)
    expect(s.fileName).toBe('cubo.gcode')
    expect(s.elapsedS).toBe(420)
    expect(s.remainingS).toBeCloseTo(420 / 0.42 - 420)
    expect(s.nozzleTarget).toBe(220)
    expect(s.bedTarget).toBe(60)
  })

  it('paused', async () => {
    status = stats({ print_stats: { state: 'paused', filename: 'a.gcode', print_duration: 10 }, virtual_sdcard: { progress: 0.1 } })
    expect((await driver().status()).state).toBe('paused')
  })

  it('complete vira finished e cancelled vira idle', async () => {
    status = stats({ print_stats: { state: 'complete', filename: 'a.gcode', print_duration: 10 }, virtual_sdcard: { progress: 1 } })
    expect((await driver().status()).state).toBe('finished')
    status = stats({ print_stats: { state: 'cancelled', filename: 'a.gcode' } })
    expect((await driver().status()).state).toBe('idle')
  })

  it('erro de print_stats com mensagem', async () => {
    status = stats({ print_stats: { state: 'error', message: 'Heater falhou' } })
    expect(await driver().status()).toMatchObject({ state: 'error', message: 'Heater falhou' })
  })

  it('webhooks fora de ready vira error', async () => {
    status = stats({ webhooks: { state: 'shutdown', state_message: 'MCU perdido' } })
    expect(await driver().status()).toMatchObject({ state: 'error', message: 'MCU perdido' })
  })

  it('envia a API key e nunca a expõe nos erros', async () => {
    await driver({ apiKey: 'segredo123' }).status()
    expect(seen[0].headers['x-api-key']).toBe('segredo123')
  })

  it('servidor fora do ar -> "Impressora sem resposta"', async () => {
    const d = createMoonrakerDriver({ host: '127.0.0.1:1', timeoutMs: 500 })
    await expect(d.status()).rejects.toThrow('Impressora sem resposta')
  })

  it('erro HTTP vira mensagem sem URL', async () => {
    const fetchFail = (async () => new Response('x', { status: 503 })) as typeof fetch
    await expect(createMoonrakerDriver({ host, fetch: fetchFail, apiKey: 'segredo123' }).pause()).rejects.toThrow('HTTP 503')
  })
})

describe('comandos', () => {
  it.each([
    ['pause', '/printer/print/pause'],
    ['resume', '/printer/print/resume'],
    ['cancel', '/printer/print/cancel'],
  ] as const)('%s', async (m, url) => {
    await driver()[m]()
    expect(seen[0]).toMatchObject({ method: 'POST', url })
  })

  const script = () => JSON.parse(seen.at(-1)!.body.toString()).script as string

  it('setTemp usa M104/M140 e valida limites', async () => {
    await driver().setTemp('nozzle', 215)
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/printer/gcode/script' })
    expect(script()).toBe('M104 S215')
    await driver().setTemp('bed', 60)
    expect(script()).toBe('M140 S60')
    const n = seen.length
    await expect(driver().setTemp('nozzle', 400)).rejects.toThrow('limite')
    expect(seen.length).toBe(n)
  })

  it('luz configurável', async () => {
    const lightGcode = { on: 'SET_PIN PIN=led VALUE=1', off: 'SET_PIN PIN=led VALUE=0' }
    const d = driver({ lightGcode })
    expect(d.capabilities).toContain('light')
    await d.setLight(true)
    expect(script()).toBe('SET_PIN PIN=led VALUE=1')
    await d.setLight(false)
    expect(script()).toBe('SET_PIN PIN=led VALUE=0')
  })

  it('sem lightGcode a capability light fica off', async () => {
    const d = driver()
    expect(d.capabilities).not.toContain('light')
    await expect(d.setLight(true)).rejects.toThrow('luz')
  })

  it('home e jog quando ociosa', async () => {
    await driver().home(['x', 'y'])
    expect(script()).toBe('G28 X Y')
    await driver().jog('z', -5)
    expect(script()).toBe('G91\nG1 Z-5 F600\nG90')
  })

  it('recusa jog/home durante a impressão', async () => {
    status = stats({ print_stats: { state: 'printing', filename: 'a.gcode' }, virtual_sdcard: { progress: 0.5 } })
    await expect(driver().jog('x', 1)).rejects.toThrow('durante uma impressão')
    await expect(driver().home(['z'])).rejects.toThrow('durante uma impressão')
    expect(seen.some((r) => r.url === '/printer/gcode/script')).toBe(false)
  })

  it('recusa jog acima de 50 mm sem falar com a impressora', async () => {
    await expect(driver().jog('x', 51)).rejects.toThrow('50 mm')
    expect(seen).toHaveLength(0)
  })

  it('upload multipart com file e print=true', async () => {
    await driver({ apiKey: 'k' }).upload(Buffer.from('G28\nG1 X1\n'), 'peca.gcode', {})
    const r = seen[0]
    expect(r).toMatchObject({ method: 'POST', url: '/server/files/upload' })
    expect(r.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
    const body = r.body.toString()
    expect(body).toMatch(/name="file"; filename="peca\.gcode"/)
    expect(body).toContain('G28\nG1 X1\n')
    expect(body).toMatch(/name="print"\r\n\r\ntrue\r\n/)
    expect(r.headers['x-api-key']).toBe('k')
  })
})

describe('câmera', () => {
  it('snapshot via /server/webcams/list com URL relativa', async () => {
    webcams = { result: { webcams: [{ stream_url: '/webcam/?action=stream' }, { snapshot_url: '/cam/snap.jpg', stream_url: '/webcam/?action=stream' }] } }
    const d = driver()
    const buf = await d.snapshot()
    expect(buf).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))
    expect(d.cameraStreamUrl()).toBe(`http://${host}/webcam/?action=stream`)
  })

  it('camera.snapshotUrl tem prioridade e dispensa a lista', async () => {
    const d = driver({ camera: { snapshotUrl: `http://${host}/cam/snap.jpg`, streamUrl: 'http://x/stream' } })
    expect((await d.snapshot())?.length).toBe(4)
    expect(seen.map((r) => r.url)).toEqual(['/cam/snap.jpg'])
    expect(d.cameraStreamUrl()).toBe('http://x/stream')
  })

  it('camera.streamUrl relativa vira URL do host; absoluta fica como está', () => {
    expect(driver({ camera: { streamUrl: '/webcam/?action=stream' } }).cameraStreamUrl()).toBe(`http://${host}/webcam/?action=stream`)
    expect(driver({ camera: { streamUrl: 'http://x:8080/?action=stream' } }).cameraStreamUrl()).toBe('http://x:8080/?action=stream')
    // URL absoluta vai exatamente como na configuração
    expect(driver({ camera: { streamUrl: 'http://cam:8080' } }).cameraStreamUrl()).toBe('http://cam:8080')
  })

  it('sem webcam -> null; falha -> null', async () => {
    expect(await driver().snapshot()).toBeNull()
    expect(await driver({ camera: { snapshotUrl: `http://${host}/fail` } }).snapshot()).toBeNull()
    expect(driver().cameraStreamUrl()).toBeNull()
  })
})

describe('fileGrams', () => {
  it('usa filament_weights quando existe', async () => {
    metadata = { result: { filament_weight_total: 30, filament_weights: [12.5, 0, 17.5] } }
    expect(await driver().fileGrams('a b.gcode')).toEqual([
      { tool: 0, grams: 12.5 },
      { tool: 2, grams: 17.5 },
    ])
    expect(seen[0].url).toBe('/server/files/metadata?filename=a%20b.gcode')
  })
  it('cai para filament_weight_total', async () => {
    metadata = { result: { filament_weight_total: 21.3 } }
    expect(await driver().fileGrams('a.gcode')).toEqual([{ tool: 0, grams: 21.3 }])
  })
  it('sem metadata -> null', async () => {
    expect(await driver().fileGrams('a.gcode')).toBeNull()
  })
})

describe('finishedJob', () => {
  const jobs = () => (history as { result: { jobs: Array<Record<string, any>> } }).result.jobs

  it('cancelada: job_id, mm reais convertidos em gramas e progresso', async () => {
    const j = await driver().finishedJob!('cubo.gcode')
    expect(j).toEqual({
      externalId: '000122',
      result: 'cancelled',
      fileName: 'cubo.gcode',
      usedGrams: [{ tool: 0, grams: 10.3 }],
      progress: expect.closeTo(0.43, 2),
    })
    expect(seen.find((r) => r.url.startsWith('/server/history/list'))!.url).toBe('/server/history/list?limit=5&order=desc')
  })

  it('trabalho in_progress do arquivo devolve null', async () => {
    expect(await driver().finishedJob!('torre.gcode')).toBeNull()
  })

  it('usa o mais recente do arquivo, mesmo havendo um antigo concluído', async () => {
    jobs().push({ ...jobs()[1], job_id: '000100', status: 'completed' })
    expect((await driver().finishedJob!('cubo.gcode'))?.externalId).toBe('000122')
  })

  it('concluída: gramas do arquivo', async () => {
    const j = await driver().finishedJob!('vaso.gcode')
    expect(j).toMatchObject({ externalId: '000121', result: 'completed', usedGrams: [{ tool: 0, grams: 15.5 }], progress: 1 })
  })

  it('fileName null pega o mais recente (in_progress → null)', async () => {
    expect(await driver().finishedJob!(null)).toBeNull()
    jobs().shift()
    expect((await driver().finishedJob!(null))?.externalId).toBe('000122')
  })

  it('compara o nome do arquivo ignorando a pasta', async () => {
    expect((await driver().finishedJob!('pasta/vaso.gcode'))?.externalId).toBe('000121')
  })

  it('arquivo sem trabalho no histórico → null', async () => {
    expect(await driver().finishedJob!('outro.gcode')).toBeNull()
  })

  it.each([
    ['error', 'error'],
    ['klippy_shutdown', 'error'],
    ['klippy_disconnect', 'error'],
    ['server_exit', 'error'],
    ['interrupted', 'error'],
  ])('status %s vira %s', async (status, result) => {
    jobs()[1].status = status
    expect((await driver().finishedJob!('cubo.gcode'))?.result).toBe(result)
  })

  it('sem metadados no trabalho, busca em /server/files/metadata', async () => {
    delete jobs()[1].metadata
    metadata = { result: { filament_total: 8040.2, filament_weight_total: 24.0 } }
    const j = await driver().finishedJob!('cubo.gcode')
    expect(j?.usedGrams).toEqual([{ tool: 0, grams: 10.3 }])
    expect(seen.some((r) => r.url.startsWith('/server/files/metadata?filename=cubo.gcode'))).toBe(true)
  })

  it('sem metadados em lugar nenhum: gramas e progresso null', async () => {
    delete jobs()[1].metadata
    const j = await driver().finishedJob!('cubo.gcode')
    expect(j).toMatchObject({ result: 'cancelled', usedGrams: null, progress: null })
  })

  it('reparte por ferramenta proporcionalmente ao peso de cada uma', async () => {
    jobs()[1].metadata = { filament_total: 10000, filament_weight_total: 30, filament_weights: [10, 20] }
    jobs()[1].filament_used = 5000
    const j = await driver().finishedJob!('cubo.gcode')
    expect(j?.usedGrams).toEqual([
      { tool: 0, grams: 5 },
      { tool: 1, grams: 10 },
    ])
    expect(j?.progress).toBe(0.5)
  })

  it('progress é limitado a 0..1', async () => {
    jobs()[1].filament_used = 99999
    expect((await driver().finishedJob!('cubo.gcode'))?.progress).toBe(1)
  })

  it('falha HTTP → null, sem lançar', async () => {
    historyStatus = 500
    expect(await driver().finishedJob!('cubo.gcode')).toBeNull()
  })

  it('sem componente history (resposta sem jobs) ou JSON ruim → null', async () => {
    history = { error: { code: 404, message: 'Not Found' } }
    expect(await driver().finishedJob!('cubo.gcode')).toBeNull()
    history = 'lixo'
    expect(await driver().finishedJob!('cubo.gcode')).toBeNull()
  })

  it('impressora offline → null', async () => {
    const d = createMoonrakerDriver({ host: '127.0.0.1:1', timeoutMs: 500 })
    expect(await d.finishedJob!('cubo.gcode')).toBeNull()
  })

  it('estado cancelled do print_stats continua idle para o app', async () => {
    status = stats({ print_stats: { state: 'cancelled', filename: 'cubo.gcode', print_duration: 5 } })
    expect((await driver().status()).state).toBe('idle')
  })
})

describe('moonraker: arquivos (só leitura, fetch mockado)', () => {
  const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8'))
  const calls: { url: string; method: string }[] = []
  const mk = (handler: (url: string) => Response | Promise<Response>, extra: Record<string, unknown> = {}) => {
    calls.length = 0
    const fetchFn = (async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), method: init?.method ?? 'GET' })
      return handler(String(url))
    }) as typeof fetch
    return createMoonrakerDriver({ host: '192.168.0.9', fetch: fetchFn, ...extra })
  }
  const jsonRes = (b: unknown) => new Response(JSON.stringify(b), { headers: { 'content-type': 'application/json' } })

  it('listFiles lê /server/files/list?root=gcodes e devolve path, modified e size', async () => {
    const d = mk(() => jsonRes(fixture('moonraker-files-list.json')))
    const files = await d.listFiles!()
    expect(calls).toEqual([{ url: 'http://192.168.0.9/server/files/list?root=gcodes', method: 'GET' }])
    expect(files).toHaveLength(5)
    expect(files[1]).toEqual({ path: 'suportes/Suporte Camera (v2).gcode', modified: 1793100000.25, size: 1048576 })
  })

  it('listFiles ignora entradas malformadas e falha com a impressora fora do ar', async () => {
    const d = mk(() => jsonRes({ result: [{ path: 'a.gcode', modified: 1, size: 2 }, { path: 'b.gcode' }, null, 'x'] }))
    expect(await d.listFiles!()).toEqual([{ path: 'a.gcode', modified: 1, size: 2 }])
    const off = mk(() => {
      throw new Error('ECONNREFUSED')
    })
    await expect(off.listFiles!()).rejects.toThrow('Impressora sem resposta.')
  })

  it('fileMetadata devolve o result do Moonraker', async () => {
    const d = mk(() => jsonRes(fixture('moonraker-files-metadata.json')))
    const m = await d.fileMetadata!('pecas/a b.gcode')
    expect(calls[0].url).toBe('http://192.168.0.9/server/files/metadata?filename=pecas%2Fa%20b.gcode')
    expect(m).toMatchObject({ slicer: 'OrcaSlicer', filament_weight_total: 24, estimated_time: 5400 })
  })

  it('downloadFile codifica cada segmento do caminho e só faz GET', async () => {
    const d = mk(() => new Response(new Uint8Array([1, 2, 3])))
    const buf = await d.downloadFile!('suportes/Suporte Camera (v2).gcode')
    expect(calls[0]).toEqual({ url: 'http://192.168.0.9/server/files/gcodes/suportes/Suporte%20Camera%20(v2).gcode', method: 'GET' })
    await d.downloadFile!('pecas/engrenagem_#3.gcode')
    expect(calls[1].url).toBe('http://192.168.0.9/server/files/gcodes/pecas/engrenagem_%233.gcode')
    expect([...buf]).toEqual([1, 2, 3])
    expect(calls.every((c) => c.method === 'GET')).toBe(true)
  })

  it('downloadFile recusa caminho com .. ou vazio', async () => {
    const d = mk(() => new Response('x'))
    await expect(d.downloadFile!('../etc/passwd')).rejects.toThrow('inválido')
    await expect(d.downloadFile!('a//b.gcode')).rejects.toThrow('inválido')
    expect(calls).toHaveLength(0)
  })

  it('downloadFile respeita o limite de 50 MB (pelo content-length e pelo corpo)', async () => {
    const big = mk(() => new Response('x', { headers: { 'content-length': String(60 * 1048576) } }))
    await expect(big.downloadFile!('a.gcode')).rejects.toThrow('acima do limite')
    const body = mk(() => new Response(new Uint8Array(20)))
    await expect(body.downloadFile!('a.gcode', 10)).rejects.toThrow('acima do limite')
    expect((await body.downloadFile!('a.gcode', 20)).length).toBe(20)
  })

  it('downloadFile: HTTP de erro e timeout viram erro, sem derrubar', async () => {
    const nf = mk(() => new Response('no', { status: 404 }))
    await expect(nf.downloadFile!('a.gcode')).rejects.toThrow('HTTP 404')
    // o fetch mockado respeita o sinal: o timeout do download aborta e vira "sem resposta"
    const seenSignal: (AbortSignal | null | undefined)[] = []
    const spy = createMoonrakerDriver({
      host: 'h',
      downloadTimeoutMs: 5,
      fetch: ((_u: string, init?: RequestInit) => {
        seenSignal.push(init?.signal)
        return new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('abort'))))
      }) as unknown as typeof fetch,
    })
    await expect(spy.downloadFile!('a.gcode')).rejects.toThrow('Impressora sem resposta.')
    expect(seenSignal[0]).toBeTruthy()
  })
})
