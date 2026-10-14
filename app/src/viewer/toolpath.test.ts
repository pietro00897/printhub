import { describe, expect, it } from 'vitest'
import { parseToolpath } from './toolpath'

const g = (...lines: string[]) => lines.join('\n')

describe('parseToolpath', () => {
  it('conta segmentos em 2 camadas e ignora o travel G0', () => {
    const t = parseToolpath(g(
      'G90', 'M82', 'G92 E0',
      'G0 X0 Y0 Z0.2',
      'G1 X10 Y0 E1', 'G1 X10 Y10 E2',
      'G0 X0 Y0 Z0.4',
      'G1 X10 Y0 E3', 'G1 X10 Y10 E4', 'G1 X0 Y10 E5',
    ))
    expect(t.segmentCount).toBe(5)
    expect(t.layers).toEqual([
      { z: 0.2, start: 0, count: 2 },
      { z: 0.4, start: 2, count: 3 },
    ])
    expect(t.positions.length).toBe(30)
    ;[0, 0, 0.2, 10, 0, 0.2].forEach((v, i) => expect(t.positions[i]).toBeCloseTo(v, 5))
    expect(t.sampled).toBe(false)
    expect(t.bounds).toEqual({ min: [0, 0, 0.2], max: [10, 10, 0.4] })
  })

  it('ignora comentários e maiúsculas/minúsculas', () => {
    const t = parseToolpath(g('g1 x5 y0 z0.2 e1 ; extrude', '; G1 X9 Y9 E9', 'G1 X6 Y0 E2'))
    expect(t.segmentCount).toBe(2)
  })

  it('suporta extrusão relativa M83', () => {
    const t = parseToolpath(g('M83', 'G1 X0 Y0 Z0.2', 'G1 X10 Y0 E0.5', 'G1 X20 Y0 E0.5'))
    expect(t.segmentCount).toBe(2)
  })

  it('G92 E0 no meio do arquivo', () => {
    const t = parseToolpath(g('G1 X1 Y0 Z0.2 E5', 'G92 E0', 'G1 X2 Y0 E1', 'G1 X3 Y0 E2'))
    expect(t.segmentCount).toBe(3)
  })

  it('retração (E negativo) e movimento só de E não contam', () => {
    const t = parseToolpath(g('G1 X1 Y0 Z0.2 E1', 'G1 E0.2', 'G1 X5 Y0 E-0.5', 'G1 E1', 'G1 X6 Y0 E1.5'))
    expect(t.segmentCount).toBe(2)
  })

  it('G91 relativo em XY', () => {
    const t = parseToolpath(g('G91', 'M83', 'G1 X5 Y0 E1', 'G1 X0 Y5 E1'))
    expect(t.segmentCount).toBe(2)
    expect(Array.from(t.positions.slice(6, 12))).toEqual([5, 0, 0, 5, 5, 0])
  })

  it('amostra quando passa do máximo', () => {
    const lines = ['G1 X0 Y0 Z0.2']
    for (let i = 1; i <= 100; i++) lines.push(`G1 X${i} Y0 E${i}`)
    const t = parseToolpath(g(...lines), 10)
    expect(t.sampled).toBe(true)
    expect(t.sampleEvery).toBeGreaterThan(1)
    expect(t.segmentCount).toBeLessThanOrEqual(10)
    expect(t.segmentCount).toBeGreaterThan(0)
    expect(t.positions.length).toBe(t.segmentCount * 6)
  })

  it('sem extrusão: bounds null e 0 camadas', () => {
    const t = parseToolpath(g('G0 X10 Y10 Z5', 'G0 X0 Y0'))
    expect(t.bounds).toBeNull()
    expect(t.layers).toEqual([])
    expect(t.segmentCount).toBe(0)
    expect(t.sampled).toBe(false)
  })

  it('aguenta 200k linhas rapidamente', () => {
    const lines: string[] = ['G1 X0 Y0 Z0.2']
    for (let i = 1; i <= 200_000; i++) lines.push(`G1 X${i % 100} Y${i % 77} Z${(Math.floor(i / 1000) + 1) * 0.2} E${i}`)
    const start = performance.now()
    const t = parseToolpath(lines.join('\n'))
    expect(t.segmentCount).toBeGreaterThan(190_000)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
