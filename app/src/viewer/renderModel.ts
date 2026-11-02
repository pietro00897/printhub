import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  type Material,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import { frameBox } from './framing'
import type { LoadedModel } from './loadModel'

type Vec3 = [number, number, number]

const BACKGROUND = '#EEF0EC'

// Câmera 3/4 (mesma direção do Scene) que enquadra a caixa inteira.
export function cameraFor(
  box: { min: Vec3; max: Vec3 },
  fovDeg = 45,
): { position: Vec3; target: Vec3; up: [0, 0, 1] } {
  const { position, target } = frameBox(box, fovDeg, 1)
  return { position, target, up: [0, 0, 1] }
}

/** Câmera escolhida pelo usuário no visualizador. */
export interface CameraPose {
  position: Vec3
  target: Vec3
  fov: number
}

// Com `camera`, renderiza uma cópia do modelo (o objeto visível e seus materiais ficam intactos)
// a partir daquele ângulo; sem ela, enquadra em 3/4 e consome o modelo.
export async function renderModelImage(
  model: LoadedModel,
  colorHex: string,
  size = 800,
  camera?: CameraPose,
): Promise<string> {
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  const material = new MeshStandardMaterial({ color: colorHex })
  const replaced = new Set<Material>()
  try {
    renderer.setSize(size, size)
    const scene = new Scene()
    scene.background = new Color(BACKGROUND)
    scene.add(new AmbientLight(0xffffff, 0.7))
    const light = new DirectionalLight(0xffffff, 1.2)
    light.position.set(100, -80, 200)
    scene.add(light)

    const object = camera ? model.object.clone(true) : model.object
    object.traverse((child) => {
      if (!(child instanceof Mesh)) return
      const original = child.material as Material | Material[]
      for (const m of Array.isArray(original) ? original : [original]) replaced.add(m)
      child.material = material
    })
    // com câmera do usuário o modelo visível segue em uso: não descarta os materiais dele
    if (!camera) replaced.forEach((m) => m.dispose())
    scene.add(object)
    object.updateMatrixWorld(true)

    let view: PerspectiveCamera
    if (camera) {
      const box = new Box3().setFromObject(object)
      const f = frameBox({ min: box.min.toArray(), max: box.max.toArray() }, camera.fov, 1)
      view = new PerspectiveCamera(camera.fov, 1, f.near, f.far)
      view.up.set(0, 0, 1)
      view.position.set(...camera.position)
      view.lookAt(...camera.target)
    } else {
      const [sx, sy, sz] = model.size
      const cam = cameraFor({ min: [-sx / 2, -sy / 2, 0], max: [sx / 2, sy / 2, sz] })
      view = new PerspectiveCamera(45, 1, 0.1, 10000)
      view.up.set(...cam.up)
      view.position.set(...cam.position)
      view.lookAt(...cam.target)
    }

    renderer.render(scene, view)
    return renderer.domElement.toDataURL('image/jpeg', 0.8)
  } finally {
    material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
