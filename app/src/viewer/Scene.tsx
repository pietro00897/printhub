import { Grid, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { Box3, Vector3, type Group, type PerspectiveCamera } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { downscaleDataUrl } from '../files/media'
import { frameBox, gridFade, type Framing } from './framing'
import type { CameraPose } from './renderModel'

function applyFraming(camera: PerspectiveCamera, controls: OrbitControlsImpl | null, f: Framing) {
  camera.position.set(...f.position)
  camera.near = f.near
  camera.far = f.far
  camera.updateProjectionMatrix()
  if (controls) {
    controls.target.set(...f.target)
    controls.minDistance = f.minDistance
    controls.maxDistance = f.maxDistance
    controls.update()
  } else {
    camera.lookAt(...f.target)
  }
}

// Enquadra o conteúdo inteiro ao montar, quando a proporção da tela muda e quando refitKey
// muda (ex.: depois de "Girar 90°"). Ajusta near/far e os limites de zoom ao tamanho da peça.
function AutoFrame({
  target,
  refitKey,
  onFramed,
}: {
  target: React.RefObject<Group | null>
  refitKey?: string
  onFramed: (cameraDistance: number) => void
}) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const aspect = useThree((s) => s.size.width / Math.max(s.size.height, 1))
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const group = target.current
    if (!group) return
    group.updateWorldMatrix(true, true)
    const box = new Box3().setFromObject(group)
    // STL corrompido pode ter vértices NaN: mantém a câmera como está
    if (box.isEmpty() || ![...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite)) return
    const f = frameBox(
      { min: box.min.toArray(), max: box.max.toArray() },
      camera.fov,
      aspect,
    )
    applyFraming(camera, controls, f)
    onFramed(new Vector3(...f.position).distanceTo(new Vector3(...f.target)))
    invalidate()
  }, [camera, controls, aspect, refitKey, target, invalidate, onFramed])
  return null
}

// Captura uma vez, 2 frames depois de montar
function ThumbnailCapture({ onThumbnail }: { onThumbnail: (dataUrl: string) => void }) {
  const gl = useThree((s) => s.gl)
  const frames = useRef(0)
  useFrame(() => {
    frames.current++
    if (frames.current !== 2) return
    downscaleDataUrl(gl.domElement.toDataURL('image/jpeg'))
      .then(onThumbnail)
      .catch(() => {})
  })
  return null
}

// Expõe a câmera atual (posição, alvo dos controles e fov) para quem quiser reproduzi-la fora da tela.
function PoseProbe({ poseRef }: { poseRef: MutableRefObject<(() => CameraPose) | null> }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  useEffect(() => {
    poseRef.current = () => ({
      position: camera.position.toArray(),
      target: controls ? controls.target.toArray() : [0, 0, 0],
      fov: camera.fov,
    })
    return () => { poseRef.current = null }
  }, [camera, controls, poseRef])
  return null
}

export function Scene({
  children,
  onThumbnail,
  refitKey,
  poseRef,
}: {
  children: ReactNode
  onThumbnail?: (dataUrl: string) => void
  refitKey?: string
  poseRef?: MutableRefObject<(() => CameraPose) | null>
}) {
  const content = useRef<Group>(null)
  const [fade, setFade] = useState(gridFade(0))
  const onFramed = useCallback((d: number) => setFade(gridFade(d)), [])
  return (
    <Canvas
      camera={{ up: [0, 0, 1], position: [180, -180, 160], fov: 45 }}
      gl={{ preserveDrawingBuffer: true }}
      className="h-full w-full"
    >
      <ambientLight intensity={0.7} />
      <directionalLight position={[100, -80, 200]} intensity={1.2} />
      {/* a grade nasce em XZ; gira para o plano XY */}
      <Grid
        args={[256, 256]}
        rotation={[Math.PI / 2, 0, 0]}
        cellSize={10}
        sectionSize={50}
        fadeDistance={fade}
        infiniteGrid={false}
      />
      <group ref={content}>{children}</group>
      <OrbitControls makeDefault />
      <AutoFrame target={content} refitKey={refitKey} onFramed={onFramed} />
      {poseRef && <PoseProbe poseRef={poseRef} />}
      {onThumbnail && <ThumbnailCapture onThumbnail={onThumbnail} />}
    </Canvas>
  )
}
