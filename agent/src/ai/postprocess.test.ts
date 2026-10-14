import { describe, expect, it } from 'vitest'
import { postprocess } from './postprocess'

describe('postprocess', () => {
  it('descarta confs abaixo do limiar', () => {
    const r = postprocess([0, 0, 1, 1, 0, 0, 0.5, 0.5], [0.07, 0.5])
    expect(r).toHaveLength(1)
    expect(r[0]!.conf).toBe(0.5)
  })

  it('NMS mantém a de maior conf entre caixas sobrepostas', () => {
    const boxes = [0.1, 0.1, 0.5, 0.5, 0.12, 0.12, 0.52, 0.52, 0.7, 0.7, 0.9, 0.9]
    const r = postprocess(boxes, [0.3, 0.6, 0.2])
    expect(r.map((d) => d.conf)).toEqual([0.6, 0.2])
    expect(r[0]!.box).toEqual({ x1: 0.12, y1: 0.12, x2: 0.52, y2: 0.52 })
  })

  it('caixas com IoU abaixo de 0,45 sobrevivem', () => {
    const r = postprocess([0, 0, 0.5, 0.5, 0.4, 0, 0.9, 0.5], [0.5, 0.4])
    expect(r).toHaveLength(2)
  })

  it('respeita limiares customizados e entrada vazia', () => {
    expect(postprocess([], [])).toEqual([])
    expect(postprocess([0, 0, 1, 1], [0.3], { confThresh: 0.5 })).toEqual([])
  })
})
