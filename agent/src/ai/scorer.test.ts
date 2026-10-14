import { describe, expect, it } from 'vitest'
import { createScorer, WARMUP_MS } from './scorer'

const LATE = WARMUP_MS + 1

describe('scorer', () => {
  it('EWMA com alpha 0,3, semeado pelo primeiro frame', () => {
    const s = createScorer('media', 0)
    expect(s.push(1, 0).smoothed).toBe(1)
    expect(s.push(0, 0).smoothed).toBeCloseTo(0.7)
    expect(s.push(0, 0).smoothed).toBeCloseTo(0.49)
  })

  it('média: 3 frames seguidos acima de 0,40', () => {
    const s = createScorer('media')
    expect(s.push(0.9, LATE).trigger).toBe(false)
    expect(s.push(0.9, LATE).trigger).toBe(false)
    expect(s.push(0.9, LATE).trigger).toBe(true)
  })

  it('alta: 2 frames acima de 0,28; baixa: limiar 0,55', () => {
    const alta = createScorer('alta')
    expect(alta.push(0.3, LATE).trigger).toBe(false)
    expect(alta.push(0.3, LATE).trigger).toBe(true)
    const baixa = createScorer('baixa')
    for (let i = 0; i < 5; i++) expect(baixa.push(0.5, LATE).trigger).toBe(false)
    expect(baixa.threshold).toBe(0.55)
  })

  it('um frame baixo no meio zera a sequência', () => {
    const s = createScorer('alta')
    s.push(0.3, LATE)
    s.push(0, LATE) // smoothed 0.21 < 0.28
    expect(s.push(0.3, LATE).trigger).toBe(false)
  })

  it('não dispara nos primeiros 90 s, mas continua calculando o score', () => {
    const s = createScorer('media')
    for (let t = 0; t < WARMUP_MS; t += 15_000) expect(s.push(1, t).trigger).toBe(false)
    expect(s.smoothed).toBe(1)
    expect(s.warming(WARMUP_MS - 1)).toBe(true)
    expect(s.warming(WARMUP_MS)).toBe(false)
    // a sequência só conta depois do aquecimento
    expect(s.push(1, WARMUP_MS).trigger).toBe(false)
    expect(s.push(1, WARMUP_MS + 15_000).trigger).toBe(false)
    expect(s.push(1, WARMUP_MS + 30_000).trigger).toBe(true)
  })

  it('ignore() silencia até cair abaixo da metade do limiar e voltar a subir', () => {
    const s = createScorer('media')
    for (let i = 0; i < 3; i++) s.push(1, LATE)
    s.ignore()
    for (let i = 0; i < 5; i++) expect(s.push(1, LATE).trigger).toBe(false)
    // cai a 0,3 (acima de 0,20): ainda silenciado
    let r = { smoothed: 1, trigger: false }
    for (let i = 0; i < 4; i++) r = s.push(0, LATE)
    expect(r.smoothed).toBeGreaterThan(0.2)
    expect(r.smoothed).toBeLessThan(0.4)
    for (let i = 0; i < 6; i++) r = s.push(0, LATE)
    expect(r.smoothed).toBeLessThan(0.2)
    const outs: boolean[] = []
    for (let i = 0; i < 6; i++) outs.push(s.push(1, LATE).trigger)
    expect(outs.some(Boolean)).toBe(true)
  })

  it('reset() limpa tudo', () => {
    const s = createScorer('media')
    for (let i = 0; i < 3; i++) s.push(1, LATE)
    s.ignore()
    s.reset()
    expect(s.smoothed).toBe(0)
    expect(s.push(1, LATE).smoothed).toBe(1)
    s.push(1, LATE)
    expect(s.push(1, LATE).trigger).toBe(true)
  })
})
