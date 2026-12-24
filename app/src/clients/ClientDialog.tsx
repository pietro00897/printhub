import { useId, useState } from 'react'
import type { Client, ClientOrder, ClientStage } from '../domain/types'
import { CLIENT_STAGES } from '../domain/types'
import { formatBRL } from '../domain/money'
import { MoneyInput, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { CloseIcon } from '../ui/icons'
import { SectionTitle, errorCls, surfaceCls } from '../ui/layout'
import { Modal } from '../ui/Modal'
import { STAGE_LABEL, deliveredText, newOrder, removeClient, setStage, toCollectCents, updateClient } from './clients'

function OrderCard({ order, onChange, onRemove }: { order: ClientOrder; onChange: (o: ClientOrder) => void; onRemove: () => void }) {
  const over = order.delivered > order.total
  const pct = order.total > 0 ? Math.min(100, Math.round((order.delivered / order.total) * 100)) : 0
  return (
    <li className={`${surfaceCls} space-y-3 p-3`}>
      <TextInput label="Pedido" value={order.title} placeholder="Ex.: chaveiros" onChange={(title) => onChange({ ...order, title })} />
      <div className="grid grid-cols-2 gap-3">
        <NumberInput label="Entregues" min={0} value={order.delivered} error={over ? 'Passa do total' : undefined} onChange={(n) => onChange({ ...order, delivered: Math.max(0, Math.round(n)) })} />
        <NumberInput label="Total" min={0} value={order.total} onChange={(n) => onChange({ ...order, total: Math.max(0, Math.round(n)) })} />
      </div>
      <MoneyInput label="Valor (R$, opcional)" min={0} cents={order.valueCents ?? 0} onChange={(valueCents) => onChange({ ...order, valueCents: Math.max(0, valueCents) })} />
      <div className="flex items-center gap-3">
        <div
          role="progressbar"
          aria-label={`Progresso de ${order.title || 'pedido'}`}
          aria-valuemin={0}
          aria-valuemax={order.total}
          aria-valuenow={Math.min(order.delivered, order.total)}
          className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700"
        >
          <div className="h-full rounded-full bg-orange-300" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-sm tabular-nums">{deliveredText(order)}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButtonCls} onClick={() => onChange({ ...order, delivered: order.delivered + 1 })}>+1 entregue</button>
        <button type="button" className={secondaryButtonCls} disabled={order.total === 0 || order.delivered === order.total} onClick={() => onChange({ ...order, delivered: order.total })}>Tudo entregue</button>
        <button type="button" className={`${secondaryButtonCls} text-danger`} onClick={onRemove}>Remover pedido</button>
      </div>
    </li>
  )
}

/** Detalhes do cliente: nome, etapa, pedidos (entregues de total) e observações. Grava a cada alteração. */
export function ClientDialog({ client, onClose, onTop }: { client: Client; onClose: () => void; onTop: () => void }) {
  const titleId = useId()
  const [name, setName] = useState(client.name)
  const [notes, setNotes] = useState(client.notes)
  const [orders, setOrders] = useState(client.orders)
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
      if (patch.name !== undefined || patch.notes !== undefined) await updateClient(client.id, patch)
      onClose()
    })
  }
  const saveOrders = (next: ClientOrder[]) => {
    setOrders(next)
    void run(() => updateClient(client.id, { orders: next }))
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
        {name.trim() !== client.name && name.trim() !== '' && (
          <button type="button" className={secondaryButtonCls} onClick={() => void run(() => updateClient(client.id, { name: name.trim() }))}>Salvar nome</button>
        )}

        <section className="space-y-3">
          <SectionTitle>Pedidos</SectionTitle>
          {orders.length === 0 && <p className="text-zinc-500">Nenhum pedido ainda.</p>}
          <ul className="list-none space-y-3 p-0">
            {orders.map((o) => (
              <OrderCard key={o.id} order={o} onChange={(next) => saveOrders(orders.map((x) => (x.id === o.id ? next : x)))} onRemove={() => saveOrders(orders.filter((x) => x.id !== o.id))} />
            ))}
          </ul>
          <button type="button" className={secondaryButtonCls} onClick={() => saveOrders([...orders, newOrder()])}>+ Adicionar pedido</button>
          {toCollectCents({ orders }) > 0 && <p className="m-0 font-semibold">Total dos pedidos: {formatBRL(toCollectCents({ orders }))}</p>}
        </section>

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
