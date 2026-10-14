import { Bounds, Grid, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useRef, type ReactNode } from 'react'
import { downscaleDataUrl } from '../files/media'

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

export function Scene({ children, onThumbnail }: { children: ReactNode; onThumbnail?: (dataUrl: string) => void }) {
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
        fadeDistance={800}
        infiniteGrid={false}
      />
      <Bounds fit clip observe>
        {children}
      </Bounds>
      <OrbitControls makeDefault />
      {onThumbnail && <ThumbnailCapture onThumbnail={onThumbnail} />}
    </Canvas>
  )
}
