import { useEffect, useRef } from 'react'
import type { PdfStyle } from '../domain/types'
import { layoutFor } from '../share/pdf'
import { Canvas2dCanvas } from '../share/pdfCanvas'
import { PDF_STYLES, samplePdfData } from '../share/pdfSample'

const THUMB_W = 150
const THUMB_H = Math.round((THUMB_W * 297) / 210)
const DENSITY = 2

function Thumb({ style }: { style: PdfStyle }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let cancelled = false
    const data = samplePdfData()
    void Canvas2dCanvas.preload(data.items.flatMap((i) => (i.imageDataUrl ? [i.imageDataUrl] : []))).then((imgs) => {
      if (cancelled) return
      layoutFor(style, data)(new Canvas2dCanvas(ctx, (THUMB_W * DENSITY) / 210, imgs), data)
    })
    return () => {
      cancelled = true
    }
  }, [style])
  return (
    <canvas
      ref={ref}
      aria-hidden
      width={THUMB_W * DENSITY}
      height={THUMB_H * DENSITY}
      style={{ width: '100%', maxWidth: THUMB_W, height: 'auto', aspectRatio: '210 / 297' }}
      className="block rounded-md border border-zinc-300 bg-white dark:border-zinc-700"
    />
  )
}

export function PdfStylePicker({ value, onChange, labelledBy }: { value: PdfStyle; onChange: (s: PdfStyle) => void; labelledBy?: string }) {
  return (
    <div className="space-y-3">
      <div role="group" aria-labelledby={labelledBy} className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {PDF_STYLES.map((s) => {
          const on = s.id === value
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(s.id)}
              className={`flex min-w-0 flex-col items-start gap-2 rounded-xl p-2 text-left transition-colors duration-150 hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.05] ${
                on ? 'outline-2 -outline-offset-2 outline-orange-600 dark:outline-orange-300' : ''
              }`}
            >
              <Thumb style={s.id} />
              <span className="text-sm font-semibold">
                {s.name}
                {on && <span className="ml-2 text-xs font-normal text-orange-800 dark:text-orange-300">Padrão</span>}
              </span>
              <span className="text-[12.5px] text-zinc-500">{s.hint}</span>
            </button>
          )
        })}
      </div>
      <p className="text-[12.5px] text-zinc-500">Orçamentos sem imagem usam sempre o estilo Placa.</p>
    </div>
  )
}
