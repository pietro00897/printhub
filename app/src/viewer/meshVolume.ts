import { Mesh, Vector3, type BufferGeometry, type Object3D } from 'three'

/**
 * Volume da malha em cm³ (arquivo em mm): soma dos volumes com sinal dos tetraedros de cada
 * triângulo com a origem, já com a matriz do mundo aplicada. Malha aberta ou corrompida dá 0
 * ou NaN: quem chama trata como "não deu para estimar".
 */
export function meshVolumeCm3(object: Object3D): number {
  object.updateMatrixWorld(true)
  const a = new Vector3()
  const b = new Vector3()
  const c = new Vector3()
  const cross = new Vector3()
  let mm3 = 0
  object.traverse((child) => {
    if (!(child instanceof Mesh)) return
    const geometry = child.geometry as BufferGeometry
    const position = geometry.getAttribute('position')
    if (!position) return
    const index = geometry.index
    const count = index ? index.count : position.count
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = index ? index.getX(i) : i
      const ib = index ? index.getX(i + 1) : i + 1
      const ic = index ? index.getX(i + 2) : i + 2
      a.fromBufferAttribute(position, ia).applyMatrix4(child.matrixWorld)
      b.fromBufferAttribute(position, ib).applyMatrix4(child.matrixWorld)
      c.fromBufferAttribute(position, ic).applyMatrix4(child.matrixWorld)
      cross.copy(b).cross(c)
      mm3 += a.dot(cross) / 6
    }
  })
  // Malha inteira com normais invertidas da volume negativo: vale o modulo. 0 e NaN seguem como estao.
  const cm3 = mm3 / 1000
  return Number.isFinite(cm3) && cm3 !== 0 ? Math.abs(cm3) : cm3
}
