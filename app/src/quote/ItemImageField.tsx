import { useId, useState } from 'react'
import type { FileRef, ItemImage } from '../domain/types'
import { ChunkLoadError } from '../platform/loadChunk'
import { secondaryButtonCls } from '../ui/fields'
import { LazyViewerModal } from '../viewer/lazyViewer'
import { ImageError, imageFromModel, imageFromUpload, modelKindOf } from './itemImage'


const FILE_BTN_CLS = `${secondaryButtonCls} cursor-pointer focus-within:outline-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40`
const LINK_BTN_CLS =
  'inline-flex min-h-11 items-center rounded text-[13.5px] font-semibold text-orange-700 hover:underline disabled:opacity-40 dark:text-orange-300 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40'

interface ModelSource {
  file: File
  ref: FileRef
  data: ArrayBuffer
}

function FilePick({
  label,
  accept,
  capture,
  disabled,
  className,
  describedBy,
  onFile,
}: {
  label: string
  accept: string
  capture?: 'environment'
  disabled: boolean
  className: string
  describedBy?: string
  onFile: (file: File) => void
}) {
  return (
    <label className={className}>
      {label}
      <input
        type="file"
        accept={accept}
        capture={capture}
        className="sr-only"
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </label>
  )
}

export function ItemImageField({
  image,
  itemName,
  colorHex,
  disabled,
  onChange,
}: {
  image: ItemImage | null
  /** Nome do item, para o alt da miniatura. */
  itemName?: string
  /** Cor do 1º filamento do item. */
  colorHex: string
  /** Orçamento congelado. */
  disabled: boolean
  onChange: (image: ItemImage | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [replacing, setReplacing] = useState(false)
  const [model, setModel] = useState<ModelSource | null>(null)
  const [adjusting, setAdjusting] = useState(false)
  const errorId = useId()
  const describedBy = error ? errorId : undefined
  const phone = typeof window !== 'undefined' && window.innerWidth < 768

  async function run(task: () => Promise<ItemImage>, keep?: ModelSource) {
    setBusy(true)
    setError(null)
    try {
      const next = await task()
      setModel(keep ?? null)
      setReplacing(false)
      onChange(next)
    } catch (e) {
      if (e instanceof ChunkLoadError) setError('Não foi possível gerar a imagem. Verifique a conexão e tente de novo.')
      else setError(e instanceof ImageError ? e.message : 'Não consegui gerar a imagem.')
    } finally {
      setBusy(false)
    }
  }

  const upload = (file: File) => void run(() => imageFromUpload(file))

  async function fromModel(file: File) {
    const kind = modelKindOf(file.name)
    let source: ModelSource | undefined
    if (kind) {
      try {
        const data = await file.arrayBuffer()
        source = {
          file,
          data,
          ref: { id: 'item-image-model', name: file.name, kind, mime: '', sizeBytes: file.size, thumbDataUrl: null, deviceId: '', partId: null, createdAt: '' },
        }
      } catch {
        // a leitura falha de novo dentro de imageFromModel, que mostra a mensagem
      }
    }
    await run(() => imageFromModel(file, colorHex), source)
  }

  const off = disabled || busy
  const pickers = (
    <div className="flex flex-wrap items-center gap-2">
      {phone && <FilePick label="Tirar foto" accept="image/*" capture="environment" disabled={off} className={FILE_BTN_CLS} describedBy={describedBy} onFile={upload} />}
      <FilePick label={phone ? 'Escolher da galeria' : 'Enviar foto'} accept="image/*" disabled={off} className={FILE_BTN_CLS} describedBy={describedBy} onFile={upload} />
      <FilePick label="Gerar do modelo" accept=".stl,.3mf,.obj" disabled={off} className={FILE_BTN_CLS} describedBy={describedBy} onFile={(f) => void fromModel(f)} />
    </div>
  )

  return (
    <div className="grid gap-2">
      <span className="text-[13px] font-medium text-zinc-500">Imagem</span>
      {image ? (
        <div className="flex flex-wrap items-center gap-3.5">
          <img
            src={image.dataUrl}
            alt={itemName?.trim() ? `Imagem do item: ${itemName.trim()}` : 'Imagem do item'}
            className="h-25 w-40 shrink-0 rounded-lg border border-zinc-300 bg-zinc-100 object-contain dark:border-zinc-700 dark:bg-zinc-800"
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" className={LINK_BTN_CLS} disabled={off} onClick={() => setReplacing((r) => !r)}>Trocar</button>
            <button type="button" className={LINK_BTN_CLS} disabled={off} onClick={() => { setModel(null); setReplacing(false); setError(null); onChange(null) }}>Remover</button>
            {image.source === 'model' && model && (
              <button type="button" className={LINK_BTN_CLS} disabled={off} onClick={() => setAdjusting(true)}>Ajustar ângulo</button>
            )}
          </div>
          {replacing && pickers}
        </div>
      ) : (
        pickers
      )}
      {busy && <p role="status" className="m-0 text-sm text-zinc-500">Gerando imagem…</p>}
      {error && <p id={errorId} role="alert" className="m-0 text-sm text-danger">{error}</p>}
      {adjusting && model && (
          <LazyViewerModal
            file={model.ref}
            data={model.data}
            colorHex={colorHex}
            onClose={() => setAdjusting(false)}
            onCapture={(dataUrl) => {
              setAdjusting(false)
              onChange({ dataUrl, source: 'model' })
            }}
          />
      )}
    </div>
  )
}
