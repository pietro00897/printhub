import { BoxGeometry, Box3, Group, Mesh } from 'three'
import { describe, expect, it } from 'vitest'
import { reseat, rotateX90 } from './reseat'

function tall() {
  const group = new Group()
  group.add(new Mesh(new BoxGeometry(10, 20, 30)))
  return group
}

describe('reseat', () => {
  it('centra em X/Y e apoia em z = 0', () => {
    const g = tall()
    g.position.set(50, 50, 50)
    const size = reseat(g)
    const box = new Box3().setFromObject(g)
    expect(size.toArray()).toEqual([10, 20, 30])
    expect(box.min.z).toBeCloseTo(0)
    expect(box.getCenter(box.min.clone()).x).toBeCloseTo(0)
  })

  it('gira 90° em X trocando Y por Z e reapoia', () => {
    const g = tall()
    reseat(g)
    const size = rotateX90(g)
    expect(size.x).toBeCloseTo(10)
    expect(size.y).toBeCloseTo(30)
    expect(size.z).toBeCloseTo(20)
    expect(new Box3().setFromObject(g).min.z).toBeCloseTo(0)
  })

  it('volta ao original depois de 4 giros', () => {
    const g = tall()
    reseat(g)
    for (let i = 0; i < 4; i++) rotateX90(g)
    const size = new Box3().setFromObject(g).getSize(g.position.clone())
    expect(size.z).toBeCloseTo(30)
    expect(new Box3().setFromObject(g).min.z).toBeCloseTo(0)
  })
})
