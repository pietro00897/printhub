import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Texture } from 'three'
import { expect, test, vi } from 'vitest'
import { disposeObject } from './dispose'

test('libera geometrias, materiais (incl. array) e texturas da árvore', () => {
  const map = new Texture()
  const normalMap = new Texture()
  const m1 = new MeshStandardMaterial({ map, normalMap })
  const m2 = new MeshBasicMaterial()
  const g1 = new BoxGeometry()
  const g2 = new BoxGeometry()
  const root = new Group()
  const child = new Group()
  child.add(new Mesh(g2, [m1, m2]))
  root.add(new Mesh(g1, new MeshBasicMaterial()), child)
  const spies = [map, normalMap, m1, m2, g1, g2].map((o) => vi.spyOn(o, 'dispose'))
  disposeObject(root)
  spies.forEach((s) => expect(s).toHaveBeenCalledTimes(1))
})
