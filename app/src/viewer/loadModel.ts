import {
  Box3,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Object3D,
} from 'three'
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'

export type ModelKind = 'stl' | 'obj' | '3mf'
export interface LoadedModel {
  object: Object3D
  triangles: number
  size: [number, number, number]
}

const INVALID = 'Arquivo 3D inválido ou corrompido.'
const ORANGE = 0xf97316

function ensureNormals(geometry: BufferGeometry) {
  const normal = geometry.getAttribute('normal')
  if (!normal || !normalsUsable(normal.array)) geometry.computeVertexNormals()
}

// Alguns exportadores gravam normais zeradas (ou NaN); sem recalcular, o modelo fica sem sombreamento.
function normalsUsable(array: ArrayLike<number>): boolean {
  let nonZero = false
  for (let i = 0; i < array.length; i++) {
    const v = array[i]
    if (!Number.isFinite(v)) return false
    if (v !== 0) nonZero = true
  }
  return nonZero
}

function parse(kind: ModelKind, data: ArrayBuffer): Object3D {
  if (kind === 'stl') {
    const geometry = new STLLoader().parse(data)
    if (!geometry.getAttribute('position')?.count) throw new Error('vazio')
    ensureNormals(geometry)
    return new Mesh(geometry, new MeshStandardMaterial({ color: ORANGE }))
  }
  if (kind === 'obj') {
    const object = new OBJLoader().parse(new TextDecoder().decode(data))
    const fallback = new MeshStandardMaterial({ color: ORANGE })
    object.traverse((child) => {
      if (!(child instanceof Mesh)) return
      ensureNormals(child.geometry)
      const m = child.material
      const bare = Array.isArray(m) ? m.length === 0 : !m || m.name === ''
      if (bare) child.material = fallback
    })
    return object
  }
  return new ThreeMFLoader().parse(data)
}

function countTriangles(object: Object3D): number {
  let total = 0
  object.traverse((child) => {
    if (!(child instanceof Mesh)) return
    const g = child.geometry as BufferGeometry
    total += (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3
  })
  return total
}

export function loadModel(kind: ModelKind, data: ArrayBuffer): LoadedModel {
  let parsed: Object3D
  try {
    parsed = parse(kind, data)
  } catch {
    throw new Error(INVALID)
  }
  const triangles = countTriangles(parsed)
  if (triangles === 0) throw new Error(INVALID)

  // Envelopa para deslocar sem mexer na transformação do arquivo; sem rotação (Z para cima)
  const object = new Group()
  object.add(parsed)
  const box = new Box3().setFromObject(object)
  const size = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  parsed.position.add(new Vector3(-center.x, -center.y, -box.min.z))
  object.updateMatrixWorld(true)
  return { object, triangles, size: [size.x, size.y, size.z] }
}
