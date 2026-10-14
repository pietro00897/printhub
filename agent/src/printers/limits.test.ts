import { describe, expect, it } from 'vitest'
import { assertIdleForMotion, validateAxes, validateJog, validateTemp } from './limits'

describe('limits', () => {
  it('aceita temperaturas dentro do limite', () => {
    expect(() => validateTemp('nozzle', 300)).not.toThrow()
    expect(() => validateTemp('bed', 0)).not.toThrow()
  })
  it.each([
    ['nozzle', 301],
    ['bed', 121],
    ['bed', -1],
    ['nozzle', NaN],
  ] as const)('recusa %s a %s', (t, c) => {
    expect(() => validateTemp(t, c)).toThrow()
  })
  it('valida jog', () => {
    expect(() => validateJog('x', -50)).not.toThrow()
    expect(() => validateJog('z', 50.1)).toThrow('50 mm')
    expect(() => validateJog('e' as never, 1)).toThrow('Eixo inválido')
  })
  it('valida eixos do home', () => {
    expect(() => validateAxes(['x', 'y'])).not.toThrow()
    expect(() => validateAxes([])).toThrow()
    expect(() => validateAxes(['w' as never])).toThrow()
  })
  it('recusa movimento durante a impressão', () => {
    expect(() => assertIdleForMotion('idle')).not.toThrow()
    expect(() => assertIdleForMotion('finished')).not.toThrow()
    expect(() => assertIdleForMotion('printing')).toThrow('durante uma impressão')
    expect(() => assertIdleForMotion('paused')).toThrow()
  })
})
