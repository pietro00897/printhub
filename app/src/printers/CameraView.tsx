import { useEffect, useState } from 'react'
import { snapshotUrl } from './printersClient'
import { useLiveSnapshots } from './useLiveSnapshots'

export const LAN_TIMEOUT_MS = 3000
export const FRAME_TIMEOUT_MS = 15_000

type Mode = 'lan' | 'live'

export function CameraView({
  printerId,
  lanUrl,
  snapshotPath,
  snapshotVersion,
}: {
  printerId: string
  lanUrl: string | null
  snapshotPath: string | null
  snapshotVersion?: string
}) {
  // Estado por origem: trocar a URL volta a tentar a LAN.
  const [lan, setLan] = useState<{ url: string | null; ok: boolean; failed: boolean }>({ url: lanUrl, ok: false, failed: false })
  const lanState = lan.url === lanUrl ? lan : { url: lanUrl, ok: false, failed: false }
  const mode: Mode = lanUrl && !lanState.failed ? 'lan' : 'live'

  useEffect(() => {
    if (!lanUrl || lanState.ok || lanState.failed) return
    const t = setTimeout(() => setLan({ url: lanUrl, ok: false, failed: true }), LAN_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [lanUrl, lanState.ok, lanState.failed])

  const frame = useLiveSnapshots(printerId, mode === 'live')
  const [now, setNow] = useState(() => Date.now())
  const [bucketMode, setBucketMode] = useState(false)
  const frameAt = frame?.at ?? null

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  // Sem frame em 15 s (ou 15 s desde o último): cai para a última foto do bucket.
  useEffect(() => {
    if (mode !== 'live') return
    const t = setTimeout(() => setBucketMode(true), FRAME_TIMEOUT_MS)
    const reset = setTimeout(() => setBucketMode(false), 0)
    return () => {
      clearTimeout(t)
      clearTimeout(reset)
    }
  }, [mode, frameAt])

  const [bucket, setBucket] = useState<{ path: string; url: string } | null>(null)
  useEffect(() => {
    if (!bucketMode || !snapshotPath) return
    let active = true
    snapshotUrl(snapshotPath)
      .then((url) => { if (active) setBucket({ path: snapshotPath, url }) })
      .catch(() => { if (active) setBucket(null) })
    return () => { active = false }
  }, [bucketMode, snapshotPath, snapshotVersion])

  const box = 'aspect-video w-full rounded-lg bg-zinc-100 object-cover dark:bg-zinc-800'

  if (mode === 'lan' && lanUrl) {
    return (
      <div className="space-y-1">
        <img
          src={lanUrl}
          alt="Câmera da impressora"
          className={box}
          onLoad={() => setLan({ url: lanUrl, ok: true, failed: false })}
          onError={() => setLan({ url: lanUrl, ok: false, failed: true })}
        />
        <p className="text-xs text-zinc-500">{lanState.ok ? 'Ao vivo (rede local)' : 'Conectando à câmera…'}</p>
      </div>
    )
  }

  if (frame && !bucketMode) {
    const s = Math.max(0, Math.round((now - frame.at) / 1000))
    return (
      <div className="space-y-1">
        <img src={frame.src} alt="Foto ao vivo da impressora" className={box} />
        <p className="text-xs text-zinc-500">Atualizado há {s} s</p>
      </div>
    )
  }

  if (bucketMode && bucket && bucket.path === snapshotPath) {
    return (
      <div className="space-y-1">
        <img src={bucket.url} alt="Última foto da impressora" className={box} />
        <p className="text-xs text-zinc-500">Última foto salva</p>
      </div>
    )
  }

  return (
    <div className={`${box} flex items-center justify-center text-sm text-zinc-500`}>
      {bucketMode ? 'Sem imagem da câmera' : 'Aguardando foto…'}
    </div>
  )
}
