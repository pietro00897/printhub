import { describe, expect, it, vi } from 'vitest'

const calls: string[] = []

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>()
  class FakeRenderer {
    domElement = {
      toDataURL: () => {
        calls.push('toDataURL')
        return 'data:image/jpeg;base64,AAAA'
      },
    }
    setSize() {}
    render() {}
    dispose() {
      calls.push('dispose')
    }
    forceContextLoss() {
      calls.push('forceContextLoss')
    }
  }
  return { ...actual, WebGLRenderer: FakeRenderer }
})

import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { cameraFor, renderModelImage } from './renderModel'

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

describe('renderModelImage', () => {
  it('libera o contexto WebGL e os materiais originais substituídos', async () => {
    calls.length = 0
    const single = new MeshBasicMaterial()
    const a = new MeshBasicMaterial()
    const b = new MeshBasicMaterial()
    const spies = [single, a, b].map((m) => vi.spyOn(m, 'dispose'))
    const group = new Group()
    group.add(new Mesh(new BoxGeometry(), single))
    group.add(new Mesh(new BoxGeometry(), [a, b]))

    const url = await renderModelImage({ object: group, triangles: 1, size: [1, 1, 1] }, '#ff0000')

    expect(url).toBe('data:image/jpeg;base64,AAAA')
    for (const s of spies) expect(s).toHaveBeenCalledTimes(1)
    expect(calls).toEqual(['toDataURL', 'dispose', 'forceContextLoss'])
  })
})
