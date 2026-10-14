import { Box3, Vector3, type Object3D } from 'three'

// Centra em X/Y e apoia na mesa (z = 0), usando a posição do próprio objeto.
export function reseat(object: Object3D): Vector3 {
  object.position.set(0, 0, 0)
  object.updateMatrixWorld(true)
  const box = new Box3().setFromObject(object)
  const center = box.getCenter(new Vector3())
  object.position.set(-center.x, -center.y, -box.min.z)
  object.updateMatrixWorld(true)
  return new Box3().setFromObject(object).getSize(new Vector3())
}

// Gira +90° em X (muitos OBJ vêm com Y para cima) e reapoia. Devolve o novo tamanho.
export function rotateX90(object: Object3D): Vector3 {
  object.rotation.x += Math.PI / 2
  return reseat(object)
}
