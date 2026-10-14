import { describe, expect, it } from 'vitest'
import { layerRange } from './layers'

const layers = [
  { z: 0.2, start: 0, count: 2 },
  { z: 0.4, start: 2, count: 3 },
  { z: 0.6, start: 5, count: 4 },
]

describe('layerRange', () => {
  it('acumula da camada 0 até upTo', () => {
    expect(layerRange(layers, 1, false)).toEqual({ start: 0, count: 5 })
  })
  it('só a camada', () => {
    expect(layerRange(layers, 1, true)).toEqual({ start: 2, count: 3 })
  })
  it('limita índices fora da faixa', () => {
    expect(layerRange(layers, 99, false)).toEqual({ start: 0, count: 9 })
    expect(layerRange(layers, -3, true)).toEqual({ start: 0, count: 2 })
  })
  it('sem camadas', () => {
    expect(layerRange([], 0, false)).toEqual({ start: 0, count: 0 })
  })
})
