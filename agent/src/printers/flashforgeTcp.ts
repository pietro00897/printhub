import net from 'node:net'
import type { PrinterState } from './types'

/**
 * Canal TCP antigo da Flashforge (porta 8899), usado só para LER o status da AD5X sem o modo LAN.
 * Cada consulta abre uma conexão, envia `~CMD\r\n` e lê até a linha `ok`. Nunca envia M601 (tomar controle)
 * nem comando de controle: a lista branca abaixo é a única porta de saída para a impressora.
 */
const ALLOWED = new Set(['M115', 'M27', 'M119', 'M105'])
const OFFLINE = 'Impressora sem resposta.'
const MAX_RESPONSE_BYTES = 64 * 1024

export interface QueryTcpOptions {
  port?: number
  timeoutMs?: number
  /** Injetável nos testes. */
  connect?: (port: number, host: string) => net.Socket
}

export function queryTcp(host: string, cmd: string, opts: QueryTcpOptions = {}): Promise<string> {
  // antes de abrir qualquer conexão
  if (!ALLOWED.has(cmd)) return Promise.reject(new Error(`Comando não permitido no modo só leitura: ${JSON.stringify(cmd)}.`))
  const port = opts.port ?? 8899
  const timeoutMs = opts.timeoutMs ?? 5_000
  const connect = opts.connect ?? ((p, h) => net.connect({ port: p, host: h }))
  return new Promise((resolve, reject) => {
    const socket = connect(port, host)
    let data = ''
    let settled = false
    const finish = (err: Error | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      if (err) reject(err)
      else resolve(data)
    }
    const timer = setTimeout(() => finish(new Error(OFFLINE)), timeoutMs)
    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(`~${cmd}\r\n`))
    socket.on('data', (chunk: string) => {
      data += chunk
      if (/(^|\n)ok\s*$/.test(data)) finish(null)
      else if (data.length > MAX_RESPONSE_BYTES) finish(new Error('Resposta inválida da impressora.'))
    })
    socket.on('error', () => finish(new Error(OFFLINE)))
    // fechou sem o "ok": resposta incompleta
    socket.on('close', () => finish(new Error(OFFLINE)))
  })
}

const num = (s: string | undefined): number | null => {
  if (s === undefined) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Valor de uma linha `Chave: valor` (o resto da linha, sem o fim de linha nem espaços finais). */
function field(text: string, key: string): string | null {
  const m = new RegExp(`^${key}:[ \t]*(.*)$`, 'm').exec(text)
  return m ? m[1].trimEnd() : null
}

export function parseM27(text: string): { progress: number; layer: number | null; layers: number | null } {
  const b = /SD printing byte (\d+)\/(\d+)/.exec(text)
  const l = /Layer:\s*(\d+)\/(\d+)/.exec(text)
  const total = b ? Number(b[2]) : 0
  return {
    progress: b && total > 0 ? Math.min(1, Number(b[1]) / total) : 0,
    layer: l ? Number(l[1]) : null,
    layers: l ? Number(l[2]) : null,
  }
}

export function parseM119(text: string): { machineStatus: string; moveMode: string; currentFile: string | null; led: boolean | null } {
  const led = field(text, 'LED')
  return {
    machineStatus: field(text, 'MachineStatus') ?? '',
    moveMode: field(text, 'MoveMode') ?? '',
    currentFile: field(text, 'CurrentFile') || null,
    led: led === '1' ? true : led === '0' ? false : null,
  }
}

export function parseM105(text: string): { nozzle: number | null; nozzleTarget: number | null; bed: number | null; bedTarget: number | null } {
  const t = /\bT0:(-?[\d.]+)\/(-?[\d.]+)/.exec(text)
  const b = /\bB:(-?[\d.]+)\/(-?[\d.]+)/.exec(text)
  return { nozzle: num(t?.[1]), nozzleTarget: num(t?.[2]), bed: num(b?.[1]), bedTarget: num(b?.[2]) }
}

/**
 * Vistos na impressora (firmware 3.1.7): `BUILDING` (imprimindo, inclusive aquecendo no início), `PAUSED` e `READY`
 * (sem trabalho, `CurrentFile` vazio). Os outros valores vêm da documentação do protocolo.
 * Desconhecido vira `idle` com mensagem: o driver não controla nada, então não precisa bloquear,
 * e uma impressão terminada não fica "imprimindo" para sempre.
 */
export function mapTcpState(machineStatus: string): { state: PrinterState; message?: string } {
  switch (machineStatus) {
    case '':
      return { state: 'offline' }
    case 'READY':
      return { state: 'idle' }
    case 'BUILDING':
    case 'BUILDING_FROM_SD':
    case 'HEATING':
    case 'BUSY':
      return { state: 'printing' }
    case 'PAUSED':
    case 'PAUSING':
      return { state: 'paused' }
    case 'BUILDING_COMPLETED':
    case 'COMPLETED':
      return { state: 'finished' }
    default:
      return { state: 'idle', message: `Estado desconhecido da AD5X: ${machineStatus}` }
  }
}
