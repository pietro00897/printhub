import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three'
import { expect, test } from 'vitest'
import { meshVolumeCm3 } from './meshVolume'

test('cubo de 20 mm tem 8 cm³ (com índice)', () => {
  expect(meshVolumeCm3(new Mesh(new BoxGeometry(20, 20, 20)))).toBeCloseTo(8, 3)
})

test('cubo de 20 mm tem 8 cm³ (sem índice)', () => {
  expect(meshVolumeCm3(new Mesh(new BoxGeometry(20, 20, 20).toNonIndexed()))).toBeCloseTo(8, 3)
})

test('deslocar o objeto não muda o volume', () => {
  const mesh = new Mesh(new BoxGeometry(20, 20, 20))
  mesh.position.set(50, 60, 70)
  const group = new Group()
  group.add(mesh)
  group.scale.set(2, 2, 2) // matriz do mundo conta: 8 × 2³
  expect(meshVolumeCm3(group)).toBeCloseTo(64, 3)
})

test('malha aberta (um triângulo solto) não dá volume utilizável', () => {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 10, 0, 0, 0, 10, 0], 3))
  const v = meshVolumeCm3(new Mesh(g))
  expect(Number.isFinite(v) && v > 0).toBe(false)
})

test('malha inteira com normais invertidas vale o módulo do volume', () => {
  const g = new BoxGeometry(20, 20, 20).toNonIndexed()
  const p = g.getAttribute('position')
  for (let i = 0; i + 2 < p.count; i += 3) {
    const bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1)
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2))
    p.setXYZ(i + 2, bx, by, bz)
  }
  expect(meshVolumeCm3(new Mesh(g))).toBeCloseTo(8, 3)
})
