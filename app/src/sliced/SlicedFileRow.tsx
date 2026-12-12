import { useState, type ReactNode } from 'react'
import { PARSE_WARNING_LABELS } from '../parser/types'
import { FileIcon } from '../ui/icons'
import { Swatch } from '../ui/layout'
import { slicedDisplayName, slicedTotalGrams, type SlicedFile } from './slicedClient'
import { fileExtension, formatNumbers, formatSource, formatWhen } from './slicedFormat'

const MAX_WARNINGS = 2

/** Miniatura 56 px (64 em ≥ md) ou, sem ela, bloco com ícone e a extensão. */
function Thumb({ url, fileName }: { url?: string; fileName: string }) {
  const [failed, setFailed] = useState(false)
  const box = 'size-14 shrink-0 overflow-hidden rounded-lg bg-zinc-100 md:size-16 dark:bg-zinc-800'
  if (url && !failed) {
    return (
      <div className={box}>
        <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} className="size-full object-cover" />
      </div>
    )
  }
  return (
    <div className={`${box} flex flex-col items-center justify-center gap-0.5 text-zinc-500`}>
      <FileIcon size={20} />
      <span className="text-[10.5px] font-semibold tracking-wide">{fileExtension(fileName)}</span>
    </div>
  )
}

/**
 * Linha de exibição de um fatiado. `leading` (ex.: caixa de marcar) e `trailing`
 * (ex.: botão por linha) são slots para a seleção, que ainda não foi decidida.
 */
export function SlicedFileRow({
  file, thumbUrl, now, leading, trailing, note,
}: { file: SlicedFile; thumbUrl?: string; now?: Date; leading?: ReactNode; trailing?: ReactNode; note?: ReactNode }) {
  const colors = file.materials.map((m) => m.colorHex).filter((c): c is string => !!c)
  const detail = [file.printerModel, formatSource(file.source)].filter(Boolean).join(' · ')
  const when = formatWhen(file.createdAt, now)
  const warnings = file.warnings.slice(0, MAX_WARNINGS)
  const extra = file.warnings.length - warnings.length
  return (
    <div className="flex items-start gap-x-3 px-4 py-3">
      {leading}
      <Thumb key={thumbUrl} url={thumbUrl} fileName={file.fileName} />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 font-medium [overflow-wrap:anywhere]">{slicedDisplayName(file)}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-zinc-500">
          {colors.length > 0 && (
            <span aria-hidden="true" className="inline-flex items-center gap-1">
              {colors.map((c, i) => <Swatch key={i} color={c} size={12} />)}
            </span>
          )}
          <span>{formatNumbers(slicedTotalGrams(file), file.hours, file.materials.length)}</span>
        </p>
        <p className="text-sm text-zinc-500">
          {detail}
          {when && <> · <time dateTime={file.createdAt}>{when}</time></>}
        </p>
        {warnings.map((w) => (
          <p key={w} className="text-sm text-amber-900 dark:text-amber-200">{PARSE_WARNING_LABELS[w] ?? w}</p>
        ))}
        {extra > 0 && <p className="text-sm text-amber-900 dark:text-amber-200">+{extra} avisos</p>}
        {note}
      </div>
      {trailing}
    </div>
  )
}
