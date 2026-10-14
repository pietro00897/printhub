import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFlashforgeDriver } from './flashforge'

interface Req {
  method: string
  url: string
  headers: IncomingMessage['headers']
  body: Buffer
}

const AUTH = { serialNumber: 'SNAD5X001', checkCode: 'seg123' }

function detail(over: Record<string, unknown> = {}) {
  return {
    code: 0,
    message: 'Success',
    detail: {
      status: 'ready',
      printProgress: 0,
      printFileName: '',
      printDuration: 0,
      estimatedTime: 0,
      rightTemp: 24.5,
      rightTargetTemp: 0,
      platTemp: 23,
      platTargetTemp: 0,
      lightStatus: 'close',
      errorCode: '',
      cameraStreamUrl: '',
      matlStationInfo: { slotInfos: [{ slotId: 3, hasFilament: true, materialName: 'PLA', materialColor: '#00FF00' }] },
      ...over,
    },
  }
}

let server: Server
let host: string
let seen: Req[]
let detailBody: unknown
let reply: unknown
let streamActive = false

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('frame-data'), Buffer.from([0xff, 0xd9])])

beforeEach(async () => {
  seen = []
  detailBody = detail()
  reply = { code: 0, message: 'Success' }
  streamActive = false
  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body: Buffer.concat(chunks) })
      if (req.url === '/?action=stream') {
        streamActive = true
        res.setHeader('content-type', 'multipart/x-mixed-replace;boundary=frame')
        res.write(Buffer.concat([Buffer.from('--frame\r\nContent-Type: image/jpeg\r\n\r\n'), jpeg, Buffer.from('\r\n--frame\r\n')]))
        res.on('close', () => {
          streamActive = false
        })
        return
      }
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(req.url === '/detail' ? detailBody : reply))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
})

const driver = (extra = {}) => createFlashforgeDriver({ host, ...AUTH, ...extra })
const sent = (i = -1) => JSON.parse(seen.at(i)!.body.toString())

describe('status', () => {
  it('ready -> idle, com serialNumber e checkCode no corpo', async () => {
    const s = await driver().status()
    expect(s).toMatchObject({ state: 'idle', progress: 0, fileName: null, remainingS: null, nozzle: 24.5, bed: 23, light: false, message: null })
    expect(seen[0].url).toBe('/detail')
    expect(sent(0)).toEqual(AUTH)
  })

  it('printing a 45%: restante = estimatedTime (sem subtrair o decorrido)', async () => {
    detailBody = detail({
      status: 'printing',
      printProgress: 0.45,
      printFileName: 'Benchy.gcode',
      printDuration: 1800,
      estimatedTime: 3600,
      rightTemp: 209,
      rightTargetTemp: 210,
      platTargetTemp: 60,
      lightStatus: 'open',
      cameraStreamUrl: 'http://10.0.0.43:8080/?action=stream',
    })
    const d = driver()
    const s = await d.status()
    expect(s).toMatchObject({
      state: 'printing',
      progress: 0.45,
      fileName: 'Benchy.gcode',
      elapsedS: 1800,
      remainingS: 3600,
      nozzleTarget: 210,
      bedTarget: 60,
      light: true,
    })
    expect(d.cameraStreamUrl()).toBe('http://10.0.0.43:8080/?action=stream')
  })

  it.each([
    ['pause', 'paused'],
    ['completed', 'finished'],
    ['cancel', 'idle'],
    ['heating', 'printing'],
    ['calibrate_doing', 'printing'],
    ['busy', 'idle'],
    ['error', 'error'],
  ])('status %s -> %s', async (raw, expected) => {
    detailBody = detail({ status: raw, errorCode: 'E0048' })
    const s = await driver().status()
    expect(s.state).toBe(expected)
    if (expected === 'error') expect(s.message).toBe('E0048')
  })

  it('cameraStreamUrl vazio -> null', async () => {
    const d = driver()
    await d.status()
    expect(d.cameraStreamUrl()).toBeNull()
  })

  it('code != 0 vira erro com a mensagem, sem vazar o checkCode', async () => {
    detailBody = { code: 1, message: 'Access code is different' }
    const err = await driver().status().catch((e: Error) => e)
    expect((err as Error).message).toContain('Access code is different')
    expect((err as Error).message).not.toContain('seg123')
  })

  it('servidor fora do ar -> "Impressora sem resposta"', async () => {
    const d = createFlashforgeDriver({ host: '127.0.0.1:1', ...AUTH, timeoutMs: 500 })
    await expect(d.status()).rejects.toThrow('Impressora sem resposta')
  })

  it('erro HTTP vira mensagem sem URL', async () => {
    const f = (async () => new Response('x', { status: 503 })) as typeof fetch
    await expect(createFlashforgeDriver({ host, ...AUTH, fetch: f }).pause()).rejects.toThrow('HTTP 503')
  })
})

describe('capabilities', () => {
  it('declara o que a referência cobre', () => {
    expect([...driver().capabilities].sort()).toEqual(['camera', 'home', 'ifs', 'jog', 'light', 'pause', 'temp', 'upload'])
  })
})

describe('comandos /control', () => {
  it.each([
    ['pause', 'pause'],
    ['resume', 'continue'],
    ['cancel', 'cancel'],
  ] as const)('%s -> jobCtl_cmd %s', async (method, action) => {
    await driver()[method]()
    expect(seen[0].url).toBe('/control')
    expect(sent(0)).toEqual({ ...AUTH, payload: { cmd: 'jobCtl_cmd', args: { jobID: '', action } } })
  })

  it('code != 0 no comando vira erro', async () => {
    reply = { code: -1, message: 'Parameters is error' }
    await expect(driver().pause()).rejects.toThrow('Parameters is error')
  })

  it('luz', async () => {
    await driver().setLight(true)
    expect(sent().payload).toEqual({ cmd: 'lightControl_cmd', args: { status: 'open' } })
    await driver().setLight(false)
    expect(sent().payload).toEqual({ cmd: 'lightControl_cmd', args: { status: 'close' } })
  })

  it('temperaturas e limites', async () => {
    await driver().setTemp('nozzle', 210)
    expect(sent().payload).toEqual({ cmd: 'temperatureCtl_cmd', args: { rightNozzle: 210 } })
    await driver().setTemp('bed', 60)
    expect(sent().payload).toEqual({ cmd: 'temperatureCtl_cmd', args: { platform: 60 } })
    const n = seen.length
    await expect(driver().setTemp('nozzle', 280)).rejects.toThrow('0 a 265')
    await expect(driver().setTemp('bed', 110)).rejects.toThrow('0 a 100')
    await expect(driver().setTemp('nozzle', 400)).rejects.toThrow('Temperatura fora do limite')
    expect(seen.length).toBe(n)
  })

  it('jog parado: consulta o status e envia moveCtrl_cmd', async () => {
    await driver().jog('x', -10)
    expect(seen.map((r) => r.url)).toEqual(['/detail', '/control'])
    expect(sent().payload).toEqual({ cmd: 'moveCtrl_cmd', args: { axis: 'x', delta: -10 } })
  })

  it('home: homingCtrl_cmd (todos os eixos)', async () => {
    await driver().home(['x', 'y', 'z'])
    expect(sent().payload).toEqual({ cmd: 'homingCtrl_cmd' })
  })

  it.each(['printing', 'pause'])('jog e home recusados com a impressora em %s', async (raw) => {
    detailBody = detail({ status: raw })
    const d = driver()
    await expect(d.jog('z', 1)).rejects.toThrow('durante uma impressão')
    await expect(d.home(['z'])).rejects.toThrow('durante uma impressão')
    expect(seen.every((r) => r.url === '/detail')).toBe(true)
  })

  it('jog fora do limite nem chama a impressora', async () => {
    await expect(driver().jog('x', 80)).rejects.toThrow('Distância fora do limite')
    expect(seen).toHaveLength(0)
  })
})

describe('upload', () => {
  const sliceInfo = `<config><plate><metadata key="prediction" value="3600"/>
<filament id="1" type="PLA" color="#FF0000" used_g="12.5"/><filament id="2" type="PETG" color="#0000FF" used_g="7"/></plate></config>`
  const file3mf = Buffer.from(zipSync({ 'Metadata/slice_info.config': strToU8(sliceInfo) }))

  it('envia multipart com os headers e o mapeamento da IFS', async () => {
    const d = driver()
    await d.upload(file3mf, 'peca.gcode.3mf', { ifs: { toolSlots: [1, 3] } })
    const r = seen[seen.length - 1]
    expect(r.url).toBe('/uploadGcode')
    expect(r.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/)
    expect(r.headers.serialnumber).toBe(AUTH.serialNumber)
    expect(r.headers.checkcode).toBe(AUTH.checkCode)
    expect(r.headers.filesize).toBe(String(file3mf.length))
    expect(r.headers.printnow).toBe('true')
    expect(r.headers.usematlstation).toBe('true')
    expect(r.headers.gcodetoolcnt).toBe('2')
    const maps = JSON.parse(Buffer.from(r.headers.materialmappings as string, 'base64').toString())
    expect(maps).toEqual([
      { toolId: 0, slotId: 1, materialName: 'PLA', toolMaterialColor: '#FF0000', slotMaterialColor: '#FF0000' },
      { toolId: 1, slotId: 3, materialName: 'PETG', toolMaterialColor: '#0000FF', slotMaterialColor: '#00FF00' },
    ])
    const text = r.body.toString('latin1')
    expect(text).toContain('name="gcodeFile"')
    expect(text).toContain('filename="peca.gcode.3mf"')
  })

  it('ferramentas com 0 g não deslocam o índice: toolId é o original', async () => {
    const info = `<config><plate><metadata key="prediction" value="60"/>
<filament id="1" type="PLA" color="#FF0000" used_g="0"/><filament id="2" type="PLA" color="#00FF00" used_g="0"/><filament id="3" type="PETG" color="#0000FF" used_g="9"/></plate></config>`
    const f = Buffer.from(zipSync({ 'Metadata/slice_info.config': strToU8(info) }))
    const d = driver()
    await d.upload(f, 'x.gcode.3mf', { ifs: { toolSlots: [1, 2, 4] } })
    const h = seen[seen.length - 1].headers
    expect(h.gcodetoolcnt).toBe('1')
    const maps = JSON.parse(Buffer.from(h.materialmappings as string, 'base64').toString())
    expect(maps).toEqual([{ toolId: 2, slotId: 4, materialName: 'PETG', toolMaterialColor: '#0000FF', slotMaterialColor: '#0000FF' }])
    expect(await d.fileGrams('x.gcode.3mf')).toEqual([{ tool: 2, grams: 9 }])
  })

  it('sem IFS: useMatlStation false, 0 ferramentas', async () => {
    await driver().upload(Buffer.from('G1 X1\n'), 'a.gcode', {})
    const h = seen[seen.length - 1].headers
    expect(h.usematlstation).toBe('false')
    expect(h.gcodetoolcnt).toBe('0')
    expect(Buffer.from(h.materialmappings as string, 'base64').toString()).toBe('[]')
  })

  it('slot inválido é recusado antes de enviar', async () => {
    await expect(driver().upload(file3mf, 'a.gcode.3mf', { ifs: { toolSlots: [5] } })).rejects.toThrow('Slot da IFS')
    expect(seen.some((r) => r.url === '/uploadGcode')).toBe(false)
  })

  it('impressora ocupada (code 2) vira erro e não guarda gramas', async () => {
    reply = { code: 2, message: 'Printer is Busy.' }
    const d = driver()
    await expect(d.upload(file3mf, 'peca.gcode.3mf', {})).rejects.toThrow('Printer is Busy.')
    expect(await d.fileGrams('peca.gcode.3mf')).toBeNull()
  })

  it('fileGrams vem do arquivo enviado', async () => {
    const d = driver()
    expect(await d.fileGrams('peca.gcode.3mf')).toBeNull()
    await d.upload(file3mf, 'peca.gcode.3mf', {})
    expect(await d.fileGrams('peca.gcode.3mf')).toEqual([
      { tool: 0, grams: 12.5 },
      { tool: 1, grams: 7 },
    ])
  })
})

describe('snapshot', () => {
  it('extrai o primeiro frame JPEG do MJPEG e fecha o stream', async () => {
    detailBody = detail({ cameraStreamUrl: `http://${host}/?action=stream` })
    const d = driver()
    const buf = await d.snapshot()
    expect(buf).not.toBeNull()
    expect(buf!.equals(jpeg)).toBe(true)
    await new Promise((r) => setTimeout(r, 100))
    expect(streamActive).toBe(false)
  })

  it('sem câmera -> null', async () => {
    expect(await driver().snapshot()).toBeNull()
  })

  it('stream que não responde -> null no timeout', async () => {
    detailBody = detail({ cameraStreamUrl: 'http://10.255.255.1:8080/?action=stream' })
    const t0 = Date.now()
    expect(await driver({ snapshotTimeoutMs: 300 }).snapshot()).toBeNull()
    expect(Date.now() - t0).toBeLessThan(3000)
  })
})
