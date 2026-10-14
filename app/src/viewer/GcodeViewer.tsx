import { useEffect, useMemo, useState } from 'react'
import { BufferAttribute, BufferGeometry } from 'three'
import { layerRange } from './layers'
import { loadToolpath } from './loadToolpath'
import { Scene } from './Scene'
import type { Toolpath } from './toolpath'

interface Props {
  data: ArrayBuffer
  latin1?: boolean
  onThumbnail?: (dataUrl: string) => void
}

function Lines({ toolpath, start, count }: { toolpath: Toolpath; start: number; count: number }) {
  const geometry = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(toolpath.positions, 3))
    return g
  }, [toolpath])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => {
    geometry.setDrawRange(start * 2, count * 2)
  }, [geometry, start, count])
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#f97316" />
    </lineSegments>
  )
}

interface Loaded { data: ArrayBuffer; latin1?: boolean; toolpath: Toolpath | null; error: string | null }

export function GcodeViewer({ data, latin1, onThumbnail }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [layer, setLayer] = useState<number | null>(null)
  const [onlyThis, setOnlyThis] = useState(false)

  useEffect(() => {
    let cancelled = false
    const load = loadToolpath(data, { latin1 })
    load.promise
      .then((tp) => {
        if (cancelled) return
        const error = tp.layers.length === 0 ? 'Nenhuma extrusão encontrada neste G-code.' : null
        setLoaded({ data, latin1, toolpath: error ? null : tp, error })
        setLayer(null)
      })
      .catch(() => {
        if (!cancelled) setLoaded({ data, latin1, toolpath: null, error: 'Não foi possível ler este G-code.' })
      })
    return () => {
      cancelled = true
      load.cancel()
    }
  }, [data, latin1])

  // resultado de outro arquivo conta como "carregando"
  const res = loaded && loaded.data === data && loaded.latin1 === latin1 ? loaded : null
  if (res?.error) return <p role="alert" className="p-4 text-red-600">{res.error}</p>
  const toolpath = res?.toolpath
  if (!toolpath) return <p className="p-4">Lendo G-code…</p>

  const total = toolpath.layers.length
  const current = Math.min(layer ?? total - 1, total - 1)
  const range = layerRange(toolpath.layers, current, onlyThis)
  const z = toolpath.layers[current].z

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1">
        <Scene onThumbnail={onThumbnail}>
          <Lines toolpath={toolpath} start={range.start} count={range.count} />
        </Scene>
      </div>
      <div className="space-y-2 p-3 text-sm">
        <input
          type="range"
          aria-label="Camada"
          className="w-full"
          min={1}
          max={total}
          value={current + 1}
          onChange={(e) => setLayer(Number(e.target.value) - 1)}
        />
        <div className="flex flex-wrap items-center gap-3">
          <span>Camada {current + 1} de {total} · Z = {Math.round(z * 100) / 100} mm</span>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={onlyThis} onChange={(e) => setOnlyThis(e.target.checked)} />
            Só esta camada
          </label>
        </div>
        {toolpath.sampled && (
          <p className="text-amber-600">
            Arquivo grande: mostrando 1 de cada {toolpath.sampleEvery} segmentos
          </p>
        )}
      </div>
    </div>
  )
}
