import { useLiveQuery } from 'dexie-react-hooks'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { db } from '../db/db'
import type { FileKind, FileRef, Project } from '../domain/types'
import { isLocal, setThumbnail, storeAttachment, withAttachment, withoutAttachment } from '../files/attach'
import { getLocalFile, removeLocalFile, requestPersistentStorage, storageEstimate } from '../files/fileStore'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { readPrintTools } from '../printers/printActions'
import { PrintToDialog } from '../printers/PrintToDialog'
import { exportFile } from '../platform/exportFile'
import type { QuoteContext } from '../quote/form'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { partFromParsed } from './record'

// three/fiber só carregam quando o visualizador abre
const ViewerModal = lazy(() => import('../viewer/ViewerModal').then((m) => ({ default: m.ViewerModal })))

export interface PartUpload {
  nonce: number
  partId: string
  files: File[]
}

const KIND_LABELS: Record<FileKind, string> = { stl: 'STL', '3mf': '3MF', obj: 'OBJ', gcode: 'GCODE', photo: 'FOTO', other: 'ARQ' }

function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(0)

export function FilesGallery(props: {
  project: Project
  deviceId: string
  disabled: boolean
  ctx: QuoteContext
  partUpload?: PartUpload | null
  // Recebe um patch aplicado ao projeto mais recente (nunca a um cópia de render).
  onChange: (patch: (current: Project) => Project) => void | Promise<void>
}) {
  const { project, deviceId, disabled, ctx, onChange } = props
  const [errors, setErrors] = useState<string[]>([])
  const [viewing, setViewing] = useState<{ file: FileRef; data: ArrayBuffer } | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [printing, setPrinting] = useState<{ file: FileRef; toolCount: number; tools: number[] } | null>(null)
  const [offer, setOffer] = useState<{ partId: string; file: File } | null>(null)
  const [storage, setStorage] = useState<{ usedBytes: number; quotaBytes: number } | null>(null)
  const thumbed = useRef(new Set<string>())
  const handled = useRef(0)

  const localIds = useLiveQuery(() => db.localFiles.where('projectId').equals(project.id).primaryKeys(), [project.id])

  const refreshStorage = () => { void storageEstimate().then(setStorage) }
  useEffect(refreshStorage, [project.files.length])

  // Sequencial: a parte lenta roda por arquivo; depois um patch acrescenta só essa referência.
  const attachAll = async (files: File[], partId: string | null) => {
    setErrors([])
    void requestPersistentStorage()
    const failed: string[] = []
    for (const file of files) {
      try {
        const ref = await storeAttachment(project.id, file, { partId, deviceId })
        await onChange((cur) => withAttachment(cur, ref))
        if (partId && (ref.kind === 'gcode' || ref.kind === '3mf')) setOffer({ partId, file })
      } catch {
        failed.push(`Não foi possível anexar ${file.name}.`)
      }
    }
    setErrors(failed)
    refreshStorage()
  }

  const upload = props.partUpload
  useEffect(() => {
    if (!upload || upload.nonce === handled.current) return
    handled.current = upload.nonce
    void attachAll(upload.files, upload.partId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [upload])

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length) void attachAll(files, null)
  }

  const open = async (file: FileRef) => {
    const stored = await getLocalFile(file.id)
    if (!stored) {
      setErrors(['Arquivo não encontrado neste aparelho.'])
      return
    }
    setViewing({ file, data: stored.data })
  }

  const fillPart = async () => {
    if (!offer) return
    const { partId, file } = offer
    setOffer(null)
    try {
      const parsed = await parseSlicedFile(file)
      await onChange((cur) => ({ ...cur, parts: cur.parts.map((p) => (p.id === partId ? partFromParsed(p, parsed, ctx) : p)) }))
    } catch {
      setErrors(['Não foi possível ler os dados deste arquivo.'])
    }
  }

  const printFile = async (file: FileRef) => {
    try {
      setPrinting({ file, ...(await readPrintTools(file)) })
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'Não foi possível ler o arquivo.'])
    }
  }

  const remove = async (file: FileRef) => {
    setRemoving(null)
    await removeLocalFile(file.id)
    await onChange((cur) => withoutAttachment(cur, file.id))
  }

  const labelCls = `${secondaryButtonCls} cursor-pointer ${disabled ? 'pointer-events-none opacity-40' : ''}`

  return (
    <section aria-label="Arquivos" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Arquivos e fotos</h2>
        <div className="flex gap-2">
          <label className={labelCls}>
            Anexar arquivo
            <input type="file" hidden multiple disabled={disabled} accept=".stl,.3mf,.obj,.gcode,.gco,.gx,image/*" onChange={onPick} />
          </label>
          <label className={labelCls}>
            Tirar foto
            <input type="file" hidden disabled={disabled} accept="image/*" capture="environment" onChange={onPick} />
          </label>
        </div>
      </div>

      {errors.map((m) => <p key={m} role="alert" className="text-sm text-red-600">{m}</p>)}

      {offer && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          <span>Preencher a peça com este arquivo?</span>
          <button type="button" className={buttonCls} onClick={() => void fillPart()}>Sim</button>
          <button type="button" className={secondaryButtonCls} onClick={() => setOffer(null)}>Não</button>
        </div>
      )}

      {project.files.length === 0 ? (
        <p className="text-sm text-zinc-500">Nenhum arquivo anexado.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {project.files.map((file) => {
            const local = isLocal(file, deviceId)
            const missing = local && localIds !== undefined && !localIds.includes(file.id)
            const part = project.parts.find((p) => p.id === file.partId)
            const canOpen = local && !missing
            const face = file.thumbDataUrl
              ? <img src={file.thumbDataUrl} alt={file.name} className="h-24 w-full rounded object-cover" />
              : <div className="flex h-24 w-full items-center justify-center rounded bg-zinc-100 text-lg font-bold text-zinc-500 dark:bg-zinc-800">{KIND_LABELS[file.kind]}</div>
            return (
              <li key={file.id} className={`space-y-1 rounded-lg bg-white p-2 shadow-sm dark:bg-zinc-900 ${local ? '' : 'opacity-60'}`}>
                {canOpen ? (
                  <button type="button" className="block w-full" aria-label={`Abrir ${file.name}`} onClick={() => void open(file)}>{face}</button>
                ) : face}
                <p className="truncate text-sm font-medium">{file.name}</p>
                <p className="text-xs text-zinc-500">{formatSize(file.sizeBytes)}{part ? ` · ${part.name}` : ''}</p>
                {!local && <span className="inline-block rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-700">Em outro aparelho</span>}
                {missing && <p className="text-xs text-red-600">Arquivo não encontrado neste aparelho</p>}
                <div className="flex flex-wrap gap-1">
                  {canOpen && (
                    <button
                      type="button"
                      className={`${secondaryButtonCls} px-2 py-1 text-sm`}
                      onClick={() => {
                        void getLocalFile(file.id).then((s) => { if (s) return exportFile(file.name, file.mime, s.data) })
                      }}
                    >
                      Salvar cópia
                    </button>
                  )}
                  {canOpen && file.kind === 'gcode' && (
                    <button type="button" className={`${secondaryButtonCls} px-2 py-1 text-sm`} aria-label={`Imprimir ${file.name} em…`} disabled={disabled} onClick={() => void printFile(file)}>
                      Imprimir em…
                    </button>
                  )}
                  {removing === file.id ? (
                    <>
                      <button type="button" className={`${buttonCls} px-2 py-1 text-sm`} onClick={() => void remove(file)}>Confirmar</button>
                      <button type="button" className={`${secondaryButtonCls} px-2 py-1 text-sm`} onClick={() => setRemoving(null)}>Cancelar</button>
                    </>
                  ) : (
                    <button type="button" disabled={disabled} className={`${secondaryButtonCls} px-2 py-1 text-sm`} onClick={() => setRemoving(file.id)}>Remover</button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {printing && (
        <PrintToDialog
          key={printing.file.id}
          source={{ localFileId: printing.file.id }}
          fileName={printing.file.name}
          toolCount={printing.toolCount}
          tools={printing.tools}
          projectId={project.id}
          partId={printing.file.partId ?? undefined}
          onClose={() => setPrinting(null)}
        />
      )}

      {storage && (
        <p className="text-xs text-zinc-500">Espaço usado no aparelho: {mb(storage.usedBytes)} MB de {mb(storage.quotaBytes)} MB</p>
      )}

      {viewing && (
        <Suspense fallback={<p role="status">Carregando visualizador…</p>}>
          <ViewerModal
            file={viewing.file}
            data={viewing.data}
            onClose={() => setViewing(null)}
            onThumbnail={(url) => {
              const cur = project.files.find((f) => f.id === viewing.file.id)
              if (!cur || cur.thumbDataUrl || thumbed.current.has(cur.id)) return
              thumbed.current.add(cur.id)
              void onChange((p) => setThumbnail(p, cur.id, url))
            }}
          />
        </Suspense>
      )}
    </section>
  )
}
