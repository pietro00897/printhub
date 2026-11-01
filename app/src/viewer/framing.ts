import { Vector3 } from 'three'

type Vec3 = [number, number, number]

export const FRAME_MARGIN = 1.15
// Direção 3/4 da câmera (mesma da miniatura estática).
const DIRECTION = new Vector3(1, -1, 0.9).normalize()
const MIN_FAR = 2000

export interface Framing {
  position: Vec3
  target: Vec3
  near: number
  far: number
  minDistance: number
  maxDistance: number
}

// Enquadra a caixa inteira numa câmera perspectiva (fov vertical em graus) a partir de uma
// esfera que a contém, respeitando o lado mais estreito da tela. Também calcula near/far que
// valem para peças de poucos milímetros até as maiores da mesa, em qualquer zoom permitido.
export function frameBox(
  box: { min: Vec3; max: Vec3 },
  fovDeg = 45,
  aspect = 1,
  margin = FRAME_MARGIN,
): Framing {
  const target: Vec3 = [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
  ]
  const radius = Math.max(
    Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]) / 2,
    0.5,
  )
  const vHalf = (fovDeg * Math.PI) / 360
  const hHalf = Math.atan(Math.tan(vHalf) * Math.max(aspect, 0.05))
  const distance = (radius / Math.sin(Math.min(vHalf, hHalf))) * margin
  const maxDistance = distance * 4
  return {
    position: [
      target[0] + DIRECTION.x * distance,
      target[1] + DIRECTION.y * distance,
      target[2] + DIRECTION.z * distance,
    ],
    target,
    near: radius / 50,
    far: Math.max((maxDistance + radius) * 2, MIN_FAR),
    minDistance: radius * 0.3,
    maxDistance,
  }
}

export const GRID_FADE_MIN = 800

// Distância a partir da qual a grade esmaece: nunca menor que 800 mm e sempre além da câmera
// enquadrada (peças grandes em tela estreita deixam a câmera a ~900 mm).
export function gridFade(cameraDistance: number): number {
  return Math.max(GRID_FADE_MIN, 2 * (Number.isFinite(cameraDistance) ? cameraDistance : 0))
}
