import { useEffect, useState, useSyncExternalStore } from 'react'
import { loadChunk } from '../platform/loadChunk'
import { dismissSupport, muteSupport, pixCode, subscribeSupport, supportVisible } from './support'

const quietBtn =
  'inline-flex min-h-11 items-center rounded-[10px] border border-graphite-line px-3.5 text-sm font-semibold text-graphite-ink hover:border-graphite-muted hover:bg-white/6 focus-visible:outline-orange-300'

/** QR do Pix desenhado no próprio aparelho (a biblioteca só baixa quando o cartão aparece). */
function PixQr({ code }: { code: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    loadChunk(() => import('qrcode'))
      .then((QR) => QR.toDataURL(code, { margin: 1, width: 264, errorCorrectionLevel: 'M', color: { dark: '#22282e', light: '#fafbf8' } }))
      .then((url) => active && setSrc(url))
      .catch(() => active && setSrc(null))
    return () => {
      active = false
    }
  }, [code])
  if (!src) return null
  return <img src={src} alt="QR code do Pix para apoiar o PrintHub" width={132} height={132} className="size-[132px] shrink-0 rounded-lg" />
}

/** Cartão discreto dentro da placa de preço, depois de enviar alguns orçamentos. */
export function SupportNudge() {
  const visible = useSyncExternalStore(subscribeSupport, supportVisible, () => false)
  const [copied, setCopied] = useState(false)
  if (!visible) return null
  const code = pixCode()

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <aside aria-label="Apoiar o PrintHub" className="mt-3 rounded-[10px] border border-graphite-line p-3 text-graphite-ink">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-[160px] flex-1">
          <p className="text-sm font-semibold">O PrintHub está te ajudando?</p>
          <p className="mt-1 text-xs leading-relaxed text-graphite-muted">
            Ele é grátis e feito por uma pessoa só. Se quiser apoiar, um Pix de qualquer valor ajuda a manter o app no ar.
          </p>
        </div>
        <PixQr code={code} />
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void copy()} className={quietBtn}>
          {copied ? 'Código copiado' : 'Copiar Pix copia e cola'}
        </button>
        <button type="button" onClick={dismissSupport} className="inline-flex min-h-11 items-center rounded-[10px] px-3 text-sm font-semibold text-graphite-ink hover:bg-white/6">
          Agora não
        </button>
        <button type="button" onClick={muteSupport} className="ml-auto inline-flex min-h-11 items-center px-1 text-xs text-graphite-muted underline underline-offset-2">
          Não mostrar mais
        </button>
      </div>
      <p role="status" className="sr-only">{copied ? 'Código Pix copiado' : ''}</p>
    </aside>
  )
}
