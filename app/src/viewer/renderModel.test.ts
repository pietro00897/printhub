import { describe, expect, it } from 'vitest'
import { cameraFor } from './renderModel'

describe('cameraFor', () => {
  it('olha para o centro da caixa a partir de uma vista 3/4', () => {
    const cam = cameraFor({ min: [0, 0, 0], max: [20, 20, 20] })
    expect(cam.target).toEqual([10, 10, 10])
    expect(cam.up).toEqual([0, 0, 1])
    expect(cam.position[0]).toBeGreaterThan(10)
    expect(cam.position[1]).toBeLessThan(10)
    expect(cam.position[2]).toBeGreaterThan(10)
    const dist = Math.hypot(cam.position[0] - 10, cam.position[1] - 10, cam.position[2] - 10)
    expect(dist).toBeGreaterThan(17.3)
  })
})
