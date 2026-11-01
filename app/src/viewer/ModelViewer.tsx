import { useEffect, useMemo, useState } from 'react'
import { secondaryButtonCls } from '../ui/fields'
import { disposeObject } from './dispose'
import { loadModel, type ModelKind } from './loadModel'
import { rotateX90 } from './reseat'
import { Scene } from './Scene'

interface Props {
  kind: ModelKind
  data: ArrayBuffer
  onThumbnail?: (dataUrl: string) => void
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('pt-BR')

export function ModelViewer({ kind, data, onThumbnail }: Props) {
  const result = useMemo(() => {
    try {
      return { model: loadModel(kind, data), error: null }
    } catch (err) {
      return { model: null, error: err instanceof Error ? err.message : 'Arquivo 3D inválido ou corrompido.' }
    }
  }, [kind, data])
  // libera a GPU ao trocar de modelo ou desmontar
  const loadedObject = result.model?.object
  useEffect(() => () => { if (loadedObject) disposeObject(loadedObject) }, [loadedObject])
  const [sizeOverride, setSizeOverride] = useState<[number, number, number] | null>(null)

  if (!result.model) return <p role="alert" className="p-4 text-red-600">{result.error}</p>
  const { model } = result
  const size = sizeOverride ?? model.size

  const rotate = () => {
    const s = rotateX90(model.object)
    setSizeOverride([s.x, s.y, s.z])
  }

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <Scene onThumbnail={onThumbnail} refitKey={size.join('x')}>
          <primitive object={model.object} />
        </Scene>
      </div>
      <div className="flex flex-wrap items-center gap-3 p-3 text-sm">
        <span>{fmt(size[0])} × {fmt(size[1])} × {fmt(size[2])} mm</span>
        <span>{model.triangles.toLocaleString('pt-BR')} triângulos</span>
        <button type="button" className={secondaryButtonCls} onClick={rotate}>Girar 90°</button>
      </div>
    </div>
  )
}
