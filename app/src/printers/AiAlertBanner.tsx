import { useEffect, useState } from 'react'
import type { AiAlert, PrinterState, PrinterStatus } from '../domain/types'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { ignoreAlert, pauseFromAlert } from './aiClient'
import { formatAgo } from './format'
import { snapshotUrl } from './printersClient'
import { notifyAlertsChanged } from './useAiAlerts'
import { useNow } from './useNow'

/** Foto do alerta (signed URL em cache). */
export function AlertPhoto({ path, alt, className }: { path: string | null; alt: string; className: string }) {
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null)
  useEffect(() => {
    if (!path) return
    let active = true
    snapshotUrl(path)
      .then((url) => { if (active) setShown({ path, url }) })
      .catch(() => { if (active) setShown(null) })
    return () => { active = false }
  }, [path])
  if (!path || shown?.path !== path) return <div className={`${className} bg-zinc-200 dark:bg-zinc-800`} aria-hidden />
  return <img src={shown.url} alt={alt} className={`${className} bg-zinc-100 object-cover dark:bg-zinc-800`} />
}

const fmtScore = (n: number): string => n.toFixed(2).replace('.', ',')

/** Banner vermelho do alerta aberto, com a contagem para a pausa automática e os botões de ação. */
export function AiAlertBanner({
  alert,
  status,
  state,
  autoPauseMin,
}: {
  alert: AiAlert
  status: PrinterStatus | undefined
  /** estado efetivo da impressora (offline quando o status está velho) */
  state: PrinterState
  autoPauseMin: number
}) {
  const now = useNow(1000)
  const [busy, setBusy] = useState<'pause' | 'ignore' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const open = alert.status === 'open'
  const noReply = state === 'offline'

  async function run(kind: 'pause' | 'ignore') {
    setBusy(kind)
    setError(null)
    try {
      if (kind === 'pause') await pauseFromAlert(alert, status?.fileName)
      else await ignoreAlert(alert.id)
      notifyAlertsChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const leftS = Math.round((Date.parse(alert.createdAt) + autoPauseMin * 60_000 - now) / 1000)
  const countdown = leftS > 0 ? `Pausa automática em ${Math.ceil(leftS / 60)} min` : 'Pausando automaticamente…'

  return (
    <section aria-label="Alerta da IA" className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
      <h2 className="font-semibold">Possível falha na impressão</h2>
      <AlertPhoto path={alert.snapshotPath} alt="Foto do alerta" className="aspect-video w-full rounded-lg" />
      <p>{formatAgo(alert.createdAt, now).replace('há ', 'Detectado há ')} · score {fmtScore(alert.score)}</p>
      {open && autoPauseMin > 0 && <p>{countdown}</p>}
      {open && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonCls} disabled={busy !== null || noReply} onClick={() => void run('pause')}>
            {busy === 'pause' ? 'Pausando…' : 'Pausar agora'}
          </button>
          <button type="button" className={secondaryButtonCls} disabled={busy !== null} onClick={() => void run('ignore')}>
            {busy === 'ignore' ? 'Enviando…' : 'Está tudo bem'}
          </button>
        </div>
      )}
      {open && noReply && <p>Impressora sem resposta</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </section>
  )
}
