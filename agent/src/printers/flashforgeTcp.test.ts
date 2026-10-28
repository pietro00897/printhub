import { readFileSync } from 'node:fs'
import net from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { mapTcpState, parseM105, parseM119, parseM27, queryTcp } from './flashforgeTcp'

// as quatro respostas reais (firmware 3.1.7, imprimindo), separadas por linha em branco
const fixture = readFileSync(new URL('./__fixtures__/ad5x-tcp-3.1.7.txt', import.meta.url), 'utf8')
const [m115, m27, m119, m105] = fixture.trim().split(/\r?\n\r?\n/).map((b) => b.replace(/\r?\n/g, '\r\n') + '\r\n')

describe('parsers', () => {
  it('parseM27: progresso e camadas', () => {
    expect(parseM27(m27)).toEqual({ progress: 0.44, layer: 25, layers: 75 })
  })

  it('parseM27: sem impressão -> zeros, sem dividir por zero', () => {
    expect(parseM27('CMD M27 Received.\r\nSD printing byte 0/0\r\nLayer: 0/0\r\nok\r\n')).toEqual({ progress: 0, layer: 0, layers: 0 })
    expect(parseM27('ok')).toEqual({ progress: 0, layer: null, layers: null })
  })

  it('parseM119: status, modo, arquivo com espaços, luz', () => {
    expect(parseM119(m119)).toEqual({ machineStatus: 'BUILDING', moveMode: 'HOMING', currentFile: 'Pecorella_luminosa_Base Pecorella .3mf', led: true })
  })

  it('parseM119: sem arquivo e sem campos', () => {
    expect(parseM119('MachineStatus: READY\r\nMoveMode: READY\r\nLED: 0\r\nCurrentFile: \r\nok\r\n')).toEqual({
      machineStatus: 'READY',
      moveMode: 'READY',
      currentFile: null,
      led: false,
    })
    expect(parseM119('ok')).toEqual({ machineStatus: '', moveMode: '', currentFile: null, led: null })
  })

  it('parseM105: bico (T0) e mesa (B)', () => {
    expect(parseM105(m105)).toEqual({ nozzle: 215.6, nozzleTarget: 215, bed: 45.1, bedTarget: 45 })
    expect(parseM105('ok')).toEqual({ nozzle: null, nozzleTarget: null, bed: null, bedTarget: null })
  })

  it('as respostas reais terminam em ok e não trazem número de série nem MAC reais', () => {
    for (const r of [m115, m27, m119, m105]) expect(r).toMatch(/(^|\n)ok\r\n$/)
    expect(m115).toContain('SNXXXXXXXXXXXX')
  })

  it('mapTcpState', () => {
    expect(mapTcpState('READY')).toEqual({ state: 'idle' })
    for (const v of ['BUILDING', 'BUILDING_FROM_SD', 'HEATING', 'BUSY']) expect(mapTcpState(v)).toEqual({ state: 'printing' })
    for (const v of ['PAUSED', 'PAUSING']) expect(mapTcpState(v)).toEqual({ state: 'paused' })
    for (const v of ['BUILDING_COMPLETED', 'COMPLETED']) expect(mapTcpState(v)).toEqual({ state: 'finished' })
    expect(mapTcpState('')).toEqual({ state: 'offline' })
    expect(mapTcpState('QUALQUER_COISA')).toEqual({ state: 'idle', message: 'Estado desconhecido da AD5X: QUALQUER_COISA' })
  })
})

describe('queryTcp', () => {
  let server: net.Server | null = null
  const received: string[] = []
  afterEach(async () => {
    received.length = 0
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()))
    server = null
  })

  async function listen(onConn: (s: net.Socket) => void): Promise<number> {
    server = net.createServer((s) => {
      s.on('error', () => {})
      s.on('data', (d) => received.push(d.toString()))
      onConn(s)
    })
    await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r))
    return (server.address() as AddressInfo).port
  }

  it('envia ~CMD\r\n e devolve a resposta até a linha ok, em pedaços', async () => {
    const port = await listen((s) => {
      s.once('data', async () => {
        s.write('CMD M27 Received.\r\nSD printing by')
        await new Promise((r) => setTimeout(r, 30))
        s.write('te 44/100\r\nLayer: 25/75\r\no')
        await new Promise((r) => setTimeout(r, 30))
        s.write('k\r\n')
      })
    })
    const out = await queryTcp('127.0.0.1', 'M27', { port })
    expect(received.join('')).toBe('~M27\r\n')
    expect(parseM27(out)).toEqual({ progress: 0.44, layer: 25, layers: 75 })
  })

  it('não confunde "ok" no meio de uma palavra com o fim da resposta', async () => {
    const port = await listen((s) => {
      s.once('data', () => {
        s.write('CurrentFile: look.3mf\r\n')
        setTimeout(() => s.write('ok\r\n'), 50)
      })
    })
    expect(await queryTcp('127.0.0.1', 'M119', { port })).toContain('ok\r\n')
  })

  it('sem resposta no prazo -> erro', async () => {
    const port = await listen(() => {})
    await expect(queryTcp('127.0.0.1', 'M105', { port, timeoutMs: 150 })).rejects.toThrow('Impressora sem resposta.')
  })

  it('conexão recusada -> erro', async () => {
    const port = await listen(() => {})
    await new Promise<void>((r) => server!.close(() => r()))
    server = null
    await expect(queryTcp('127.0.0.1', 'M105', { port, timeoutMs: 1000 })).rejects.toThrow('Impressora sem resposta.')
  })

  it('fecha a conexão depois da resposta', async () => {
    let closed = false
    const port = await listen((s) => {
      s.on('close', () => (closed = true))
      s.once('data', () => s.write('T0:1/0 B:2/0\r\nok\r\n'))
    })
    await queryTcp('127.0.0.1', 'M105', { port })
    await new Promise((r) => setTimeout(r, 50))
    expect(closed).toBe(true)
  })

  it.each(['M601', 'M602', 'G28', 'M104 S200', 'M24', 'M115\r\nM601', 'm115', '~M115', ''])('lista branca: "%s" lança antes de abrir conexão', async (cmd) => {
    let opened = false
    const connect = () => {
      opened = true
      return new net.Socket()
    }
    await expect(queryTcp('127.0.0.1', cmd, { connect })).rejects.toThrow('Comando não permitido')
    expect(opened).toBe(false)
  })

  it('aceita os quatro comandos de leitura', async () => {
    const port = await listen((s) => s.on('data', () => s.write('ok\r\n')))
    for (const cmd of ['M115', 'M27', 'M119', 'M105']) await queryTcp('127.0.0.1', cmd, { port })
    expect(received).toEqual(['~M115\r\n', '~M27\r\n', '~M119\r\n', '~M105\r\n'])
  })
})
