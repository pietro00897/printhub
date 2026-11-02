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

describe('renderModelImage com câmera do usuário', () => {
  it('usa a posição e o alvo dados, a cor do filamento e o fundo claro, sem mexer no modelo visível', async () => {
    const three = await import('three')
    const rendered: { scene: import('three').Scene; camera: import('three').PerspectiveCamera }[] = []
    const proto = three.WebGLRenderer.prototype as unknown as { render: (s: unknown, c: unknown) => void }
    const orig = proto.render
    proto.render = (scene, camera) => rendered.push({ scene: scene as never, camera: camera as never })
    try {
      const mat = new MeshBasicMaterial()
      const dispose = vi.spyOn(mat, 'dispose')
      const group = new Group()
      group.add(new Mesh(new BoxGeometry(10, 10, 10), mat))
      const url = await renderModelImage({ object: group, triangles: 1, size: [10, 10, 10] }, '#00ff00', 800, {
        position: [50, 0, 0],
        target: [0, 0, 0],
        fov: 30,
      })
      expect(url).toBe('data:image/jpeg;base64,AAAA')
      const { scene, camera } = rendered[0]
      expect(camera.position.toArray()).toEqual([50, 0, 0])
      expect(camera.fov).toBe(30)
      expect(camera.up.toArray()).toEqual([0, 0, 1])
      expect((scene.background as import('three').Color).getHexString()).toBe('eef0ec')
      const mesh = scene.children.flatMap((c) => c.children).find((c) => c instanceof Mesh) as import('three').Mesh
      expect((mesh.material as import('three').MeshStandardMaterial).color.getHexString()).toBe('00ff00')
      // o modelo do visualizador segue com o material e o pai originais
      expect((group.children[0] as import('three').Mesh).material).toBe(mat)
      expect(dispose).not.toHaveBeenCalled()
    } finally {
      proto.render = orig
    }
  })
})
