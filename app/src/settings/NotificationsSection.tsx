import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { isOnline } from '../agents/agentsClient'
import { insertJob } from '../agents/jobsClient'
import { useAgents } from '../agents/useAgents'
import { friendlyError } from '../cloud/friendlyError'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import { openExternal } from '../platform/openExternal'
import { DEFAULT_NTFY_SERVER, generateTopic, ntfyServerError } from './ntfyTopic'
import { TextInput, buttonCls, secondaryButtonCls } from '../ui/fields'
import { SectionTitle } from '../ui/layout'

const stripServer = (server: string) => server.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')

export function NotificationsSection() {
  const settings = useLiveQuery(() => repo.settings.get(SETTINGS_ID), [])
  const { agents } = useAgents()
  const [confirming, setConfirming] = useState(false)
  const [serverDraft, setServerDraft] = useState<string | null>(null)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const [sending, setSending] = useState(false)
  if (!settings) return null

  const topic = settings.ntfyTopic ?? ''
  const server = settings.ntfyServer || DEFAULT_NTFY_SERVER
  const host = stripServer(server)
  // Todo agente lê o tópico das configurações sincronizadas; basta um agente online para o teste.
  const canNotify = agents.some((a) => !a.paused && isOnline(a))

  const patch = (p: { ntfyServer?: string; ntfyTopic?: string }) =>
    repo.settings.update(SETTINGS_ID, (cur) => ({ ...cur, ...p }))

  const open = async () => {
    try {
      await openExternal(`ntfy://${host}/${topic}`)
    } catch {
      await openExternal(`https://${host}/${topic}`)
    }
  }

  const sendTest = async () => {
    setSending(true)
    setMessage(null)
    try {
      await insertJob({
        kind: 'notify',
        requires: 'notify',
        payload: { title: 'Teste do PrintHub', message: 'Se você está vendo isto, as notificações funcionam.' },
      })
      setMessage({ text: 'Teste enviado: confira o ntfy no celular.', error: false })
    } catch (e) {
      setMessage({ text: friendlyError(e, { fallback: 'Não consegui enviar o teste. Tente de novo em instantes.' }), error: true })
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="space-y-4">
      <SectionTitle>Notificações</SectionTitle>
      <div className="grid gap-3">
        {!topic ? (
          <>
            <p className="text-sm text-zinc-500">Os alertas da IA chegam pelo app ntfy. Gere um tópico privado para começar.</p>
            <div>
              <button type="button" className={buttonCls} onClick={() => void patch({ ntfyTopic: generateTopic() })}>Gerar tópico</button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm">Tópico: <code data-testid="ntfy-topic">{topic}</code></p>
            <TextInput
              label="Servidor ntfy"
              value={serverDraft ?? server}
              onChange={setServerDraft}
              type="url"
              autoCapitalize="none"
              error={serverDraft === null ? undefined : ntfyServerError(serverDraft)}
            />
            {serverDraft !== null && serverDraft !== server && (
              <div>
                <button
                  type="button"
                  className={secondaryButtonCls}
                  disabled={!!ntfyServerError(serverDraft)}
                  onClick={() => { void patch({ ntfyServer: serverDraft.trim() || DEFAULT_NTFY_SERVER }).then(() => setServerDraft(null)) }}
                >
                  Salvar servidor
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryButtonCls} onClick={() => void open()}>Abrir no ntfy</button>
              <button type="button" className={secondaryButtonCls} disabled={!canNotify || sending} onClick={() => void sendTest()}>Enviar teste</button>
              {confirming ? (
                <>
                  <button type="button" className={secondaryButtonCls} onClick={() => { void patch({ ntfyTopic: generateTopic() }); setConfirming(false) }}>Confirmar novo tópico</button>
                  <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(false)}>Cancelar</button>
                </>
              ) : (
                <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(true)}>Gerar novo</button>
              )}
            </div>
            {!canNotify && <p className="text-[12.5px] text-zinc-500">Nenhum agente online com notificações</p>}
            {confirming && <p className="text-[12.5px] text-amber-900 dark:text-amber-200">O tópico atual deixa de funcionar: você precisará assinar o novo no ntfy.</p>}
            {message && <p role={message.error ? 'alert' : 'status'} className={`text-sm ${message.error ? 'text-danger' : 'text-green-800 dark:text-green-300'}`}>{message.text}</p>}
          </>
        )}
      </div>
    </section>
  )
}
