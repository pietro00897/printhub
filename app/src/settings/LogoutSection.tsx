import { useState } from 'react'
import { db } from '../db/db'
import { hasDirty } from '../sync/hasDirty'
import { useSync } from '../app/syncContext'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { noticeCls } from '../ui/layout'

/**
 * Sair: se ainda há alteração que não subiu para a nuvem, avisa antes. Outra conta que entrar
 * neste aparelho depois apaga os dados locais, e essas alterações se perderiam.
 */
/** Pede a sincronização e espera um pouco: se já havia uma em andamento, o pedido volta na hora. */
async function syncAndCheck(requestSync: () => Promise<void>, tries = 10, waitMs = 400): Promise<boolean> {
  await requestSync().catch(() => {})
  for (let i = 0; i < tries; i++) {
    if (!(await hasDirty(db))) return false
    await new Promise((r) => setTimeout(r, waitMs))
  }
  return hasDirty(db)
}

export function LogoutSection({ onLogout, waitMs = 400 }: { onLogout: () => void; waitMs?: number }) {
  const { requestSync } = useSync()
  const [pending, setPending] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function tryLogout() {
    setBusy(true)
    setMsg(null)
    try {
      if (await syncAndCheck(requestSync, 10, waitMs)) setPending(true)
      else onLogout()
    } finally {
      setBusy(false)
    }
  }

  async function retry() {
    setBusy(true)
    try {
      if (await syncAndCheck(requestSync, 10, waitMs)) setMsg('Ainda não deu para enviar. Confira a internet e tente de novo.')
      else onLogout()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 border-t border-zinc-300 pt-8 dark:border-zinc-700">
      {!pending ? (
        <button type="button" className={secondaryButtonCls} disabled={busy} onClick={() => void tryLogout()}>
          {busy ? 'Saindo…' : 'Sair'}
        </button>
      ) : (
        <div role="alert" className={`${noticeCls} space-y-3`}>
          <p>
            Tem alteração que ainda não foi enviada para a nuvem. Se você sair e outra conta entrar neste aparelho, ela se perde.
          </p>
          {msg && <p>{msg}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonCls} disabled={busy} onClick={() => void retry()}>
              {busy ? 'Enviando…' : 'Enviar agora e sair'}
            </button>
            <button type="button" className={secondaryButtonCls} disabled={busy} onClick={onLogout}>Sair mesmo assim</button>
            <button type="button" className={secondaryButtonCls} disabled={busy} onClick={() => { setPending(false); setMsg(null) }}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  )
}
