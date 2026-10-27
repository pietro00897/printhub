import { lazy, Suspense, useEffect, useMemo, useRef } from 'react'
import type { FileRef } from '../domain/types'
import { captureCanvas } from '../files/media'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { hasWebGL } from './webgl'

// three/fiber só entram por aqui, em chunks separados
const ModelViewer = lazy(() => import('./ModelViewer').then((m) => ({ default: m.ModelViewer })))
const GcodeViewer = lazy(() => import('./GcodeViewer').then((m) => ({ default: m.GcodeViewer })))

interface Props {
  file: FileRef
  data: ArrayBuffer
  onClose: () => void
  onThumbnail?: (dataUrl: string) => void
  /** Com ela, mostra "Usar esta imagem": captura a cena atual (JPEG 0,8, até 800 px). */
  onCapture?: (dataUrl: string) => void
}

function Photo({ file, data }: { file: FileRef; data: ArrayBuffer }) {
  const url = useMemo(() => URL.createObjectURL(new Blob([data], { type: file.mime || 'image/jpeg' })), [data, file.mime])
  // revoga com atraso: o StrictMode monta/desmonta/monta e a imagem ainda usa a URL
  useEffect(() => () => { setTimeout(() => URL.revokeObjectURL(url), 1000) }, [url])
  return <img src={url} alt={file.name} className="mx-auto max-h-full max-w-full object-contain" />
}

function Body({ file, data, onThumbnail }: Pick<Props, 'file' | 'data' | 'onThumbnail'>) {
  if (file.kind === 'photo') return <Photo file={file} data={data} />
  if (file.kind === 'other') return <p className="p-4">Sem visualização para este tipo.</p>
  if (!hasWebGL()) return <p className="p-4">Este aparelho não suporta visualização 3D.</p>
  return (
    <Suspense fallback={<p className="p-4">Carregando visualizador…</p>}>
      {file.kind === 'gcode' ? (
        <GcodeViewer data={data} latin1={file.name.toLowerCase().endsWith('.gx')} onThumbnail={onThumbnail} />
      ) : (
        <ModelViewer kind={file.kind} data={data} onThumbnail={onThumbnail} />
      )}
    </Suspense>
  )
}

export function ViewerModal({ file, data, onClose, onThumbnail, onCapture }: Props) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const capture = () => {
    const canvas = bodyRef.current?.querySelector('canvas')
    if (canvas && onCapture) onCapture(captureCanvas(canvas))
  }
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-zinc-900"
    >
      <div className="flex items-center justify-between gap-3 border-b border-zinc-200 p-3 dark:border-zinc-800">
        <span className="truncate font-medium">{file.name}</span>
        <div className="flex items-center gap-2">
          {onCapture && <button type="button" className={buttonCls} onClick={capture}>Usar esta imagem</button>}
          <button type="button" className={secondaryButtonCls} onClick={onClose}>Fechar</button>
        </div>
      </div>
      <div ref={bodyRef} className="min-h-0 flex-1">
        <Body file={file} data={data} onThumbnail={onThumbnail} />
      </div>
    </div>
  )
}
