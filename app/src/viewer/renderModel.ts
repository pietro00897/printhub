import {
  AmbientLight,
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

export async function renderModelImage(
  model: LoadedModel,
  colorHex: string,
  size = 800,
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

    model.object.traverse((child) => {
      if (!(child instanceof Mesh)) return
      const original = child.material as Material | Material[]
      for (const m of Array.isArray(original) ? original : [original]) replaced.add(m)
      child.material = material
    })
    replaced.forEach((m) => m.dispose())
    scene.add(model.object)
    model.object.updateMatrixWorld(true)

    const [sx, sy, sz] = model.size
    const cam = cameraFor({ min: [-sx / 2, -sy / 2, 0], max: [sx / 2, sy / 2, sz] })
    const camera = new PerspectiveCamera(45, 1, 0.1, 10000)
    camera.up.set(...cam.up)
    camera.position.set(...cam.position)
    camera.lookAt(...cam.target)

    renderer.render(scene, camera)
    return renderer.domElement.toDataURL('image/jpeg', 0.8)
  } finally {
    material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
