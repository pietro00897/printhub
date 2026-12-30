import { useId, useState } from 'react'
import type { Client, ClientStage } from '../domain/types'
import { CLIENT_STAGES } from '../domain/types'
import { ClientProjects } from '../projects/ClientProjects'
import { TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { phoneProblem } from './phone'
import { CloseIcon } from '../ui/icons'
import { errorCls } from '../ui/layout'
import { Modal } from '../ui/Modal'
import { STAGE_LABEL, removeClient, setStage, updateClient } from './clients'

/** Detalhes do cliente: nome, etapa, projetos e orçamentos dele, pedidos antigos e observações. Grava a cada alteração. */
export function ClientDialog({ client, onClose, onTop }: { client: Client; onClose: () => void; onTop: () => void }) {
  const titleId = useId()
  const [name, setName] = useState(client.name)
  const [notes, setNotes] = useState(client.notes)
  const [phone, setPhone] = useState(client.phone ?? '')
  const phoneId = useId()
  const phoneError = phoneProblem(phone)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')

  async function run(fn: () => Promise<void>) {
    setError('')
    try {
      await fn()
    } catch {
      setError('Não consegui salvar. Tente de novo.')
    }
  }
  // Qualquer jeito de fechar (X, Esc, Fechar) grava nome e observações pendentes.
  function close() {
    void run(async () => {
      const patch: Parameters<typeof updateClient>[1] = {}
      if (name.trim() && name.trim() !== client.name) patch.name = name.trim()
      if (notes !== client.notes) patch.notes = notes
      if (phone.trim() !== (client.phone ?? '')) patch.phone = phone.trim()
      if (patch.name !== undefined || patch.notes !== undefined || patch.phone !== undefined) await updateClient(client.id, patch)
      onClose()
    })
  }

  return (
    <Modal labelledBy={titleId} onClose={close} className="md:w-[min(560px,calc(100vw-64px))]">
      <div className="flex items-center gap-3 border-b border-zinc-300 px-4 py-3 dark:border-zinc-700">
        <h2 id={titleId} className="min-w-0 flex-1 truncate text-lg font-[650] [font-stretch:108%]">{client.name}</h2>
        <button type="button" aria-label="Fechar janela" className={`${secondaryButtonCls} size-11 px-0`} onClick={close}><CloseIcon /></button>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextInput
            label="Nome"
            value={name}
            onChange={setName}
          />
          <label className="block space-y-1">
            <span className="text-[13px] font-medium text-zinc-500">Etapa</span>
            <select className={inputCls} value={client.stage} onChange={(e) => void run(() => setStage(client.id, e.target.value as ClientStage))}>
              {CLIENT_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
          </label>
        </div>
        <div>
          <label className="block space-y-1" htmlFor={phoneId}>
            <span className="text-[13px] font-medium text-zinc-500">WhatsApp (opcional)</span>
            <input
              id={phoneId}
              className={inputCls}
              type="tel"
              inputMode="tel"
              // é o número do cliente: o navegador não deve sugerir o da própria pessoa
              autoComplete="off"
              placeholder="(32) 99999-1234"
              value={phone}
              aria-invalid={phoneError ? true : undefined}
              aria-describedby={`${phoneId}-nota`}
              onChange={(e) => setPhone(e.target.value)}
              onBlur={() => {
                if (phone.trim() !== (client.phone ?? '')) void run(() => updateClient(client.id, { phone: phone.trim() }))
              }}
            />
          </label>
          <p id={`${phoneId}-nota`} className={`mt-1 text-[12.5px] ${phoneError ? 'text-danger' : 'text-zinc-500'}`}>
            {phoneError ?? 'Com o número, "Enviar WhatsApp" no orçamento abre a conversa direto. Fica só na sua conta.'}
          </p>
        </div>
        {name.trim() !== client.name && name.trim() !== '' && (
          <button type="button" className={secondaryButtonCls} onClick={() => void run(() => updateClient(client.id, { name: name.trim() }))}>Salvar nome</button>
        )}

        {/* Projetos e orçamentos do cliente; os pedidos antigos ficam só leitura, com "Transformar em projeto". */}
        <ClientProjects clientId={client.id} onLeave={close} />

        <label className="block space-y-1">
          <span className="text-[13px] font-medium text-zinc-500">Observações</span>
          <textarea
            className={inputCls}
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== client.notes) void run(() => updateClient(client.id, { notes }))
            }}
          />
        </label>
        {error && <p role="alert" className={errorCls}>{error}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-300 px-4 py-3 dark:border-zinc-700">
        {confirming ? (
          <>
            <span className="text-sm">Excluir {client.name}?</span>
            <button type="button" className={`${secondaryButtonCls} text-danger`} onClick={() => void run(async () => { await removeClient(client.id); onClose() })}>Sim, excluir</button>
            <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(false)}>Não</button>
          </>
        ) : (
          <>
            <button type="button" className={`${secondaryButtonCls} text-danger`} onClick={() => setConfirming(true)}>Excluir cliente</button>
            <button type="button" className={secondaryButtonCls} onClick={onTop}>Mover para o topo</button>
          </>
        )}
        <button
          type="button"
          className={`${buttonCls} ml-auto`}
          onClick={close}
        >
          Fechar
        </button>
      </div>
    </Modal>
  )
}
