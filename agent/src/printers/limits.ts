import type { Axis, PrinterState } from './types'

export const MAX_NOZZLE_C = 300
export const MAX_BED_C = 120
export const MAX_JOG_MM = 50

const AXES: Axis[] = ['x', 'y', 'z']

export function isAxis(v: unknown): v is Axis {
  return typeof v === 'string' && (AXES as string[]).includes(v)
}

export function validateTemp(target: 'nozzle' | 'bed', celsius: number): void {
  if (target !== 'nozzle' && target !== 'bed') throw new Error('Alvo de temperatura inválido.')
  if (typeof celsius !== 'number' || !Number.isFinite(celsius)) {
    throw new Error('Temperatura inválida.')
  }
  const max = target === 'nozzle' ? MAX_NOZZLE_C : MAX_BED_C
  if (celsius < 0 || celsius > max) {
    throw new Error(`Temperatura fora do limite: ${target === 'nozzle' ? 'o bico' : 'a mesa'} aceita de 0 a ${max} °C.`)
  }
}

export function validateJog(axis: Axis, mm: number): void {
  if (!isAxis(axis)) throw new Error('Eixo inválido: use x, y ou z.')
  if (typeof mm !== 'number' || !Number.isFinite(mm)) throw new Error('Distância inválida.')
  if (Math.abs(mm) > MAX_JOG_MM) throw new Error(`Distância fora do limite: no máximo ${MAX_JOG_MM} mm por movimento.`)
}

export function validateAxes(axes: Axis[]): void {
  if (!Array.isArray(axes) || axes.length === 0 || !axes.every(isAxis)) {
    throw new Error('Eixo inválido: use x, y ou z.')
  }
}

export function assertIdleForMotion(state: PrinterState): void {
  if (state === 'printing' || state === 'paused') {
    throw new Error('Não é possível mover os eixos durante uma impressão.')
  }
  if (state === 'offline') throw new Error('Impressora sem resposta.')
}
