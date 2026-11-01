import { Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { frameBox, gridFade } from './framing'

type Vec3 = [number, number, number]

function boxOf(sx: number, sy: number, sz: number) {
  return { min: [-sx / 2, -sy / 2, 0] as Vec3, max: [sx / 2, sy / 2, sz] as Vec3 }
}

function corners(b: { min: Vec3; max: Vec3 }): Vector3[] {
  const out: Vector3[] = []
  for (const x of [b.min[0], b.max[0]])
    for (const y of [b.min[1], b.max[1]])
      for (const z of [b.min[2], b.max[2]]) out.push(new Vector3(x, y, z))
  return out
}

function cameraFrom(f: ReturnType<typeof frameBox>, fov: number, aspect: number) {
  const cam = new PerspectiveCamera(fov, aspect, f.near, f.far)
  cam.up.set(0, 0, 1)
  cam.position.set(...f.position)
  cam.lookAt(...f.target)
  cam.updateMatrixWorld(true)
  cam.updateProjectionMatrix()
  return cam
}

describe('frameBox', () => {
  const sizes: Vec3[] = [
    [5, 5, 5],
    [20, 20, 20],
    [200, 200, 200],
    [200, 200, 150],
    [250, 250, 250],
    [250, 20, 5],
  ]
  for (const aspect of [390 / 600, 1, 1280 / 720]) {
    for (const s of sizes) {
      it(`enquadra ${s.join('x')} com aspecto ${aspect.toFixed(2)}`, () => {
        const box = boxOf(...s)
        const f = frameBox(box, 45, aspect)
        const cam = cameraFrom(f, 45, aspect)
        const m = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
        for (const c of corners(box)) {
          const p = c.clone().applyMatrix4(m)
          expect(Math.abs(p.x)).toBeLessThanOrEqual(1)
          expect(Math.abs(p.y)).toBeLessThanOrEqual(1)
          const depth = c.distanceTo(cam.position)
          expect(depth).toBeGreaterThan(f.near)
          expect(depth).toBeLessThan(f.far)
        }
      })
    }
  }

  it('limites de zoom ficam dentro de near/far', () => {
    const f = frameBox(boxOf(5, 5, 5), 45, 1)
    const dist = new Vector3(...f.position).distanceTo(new Vector3(...f.target))
    expect(f.minDistance).toBeGreaterThan(f.near)
    expect(f.maxDistance + 10).toBeLessThan(f.far)
    expect(f.maxDistance).toBeGreaterThan(dist)
  })

  it('a peça grande não corta no afastamento máximo', () => {
    const f = frameBox(boxOf(250, 250, 250), 45, 1)
    expect(f.maxDistance + 250).toBeLessThan(f.far)
  })
})

describe('gridFade', () => {
  it('mantém 800 para peças pequenas', () => {
    expect(gridFade(30)).toBe(800)
    expect(gridFade(400)).toBe(800)
  })
  it('passa a 2x a distância quando a câmera está longe', () => {
    expect(gridFade(900)).toBe(1800)
  })
  it('ignora valor não finito', () => {
    expect(gridFade(NaN)).toBe(800)
  })
})
