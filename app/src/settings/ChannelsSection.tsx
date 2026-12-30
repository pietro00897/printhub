import { useState } from 'react'
import { repo } from '../db/repo'
import type { ChannelFeePer, ChannelTier, SalesChannel } from '../domain/types'
import { DraftNotice } from '../draft/DraftNotice'
import { useDraft } from '../draft/useDraft'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { focusFirstInvalid } from '../ui/formValidity'
import { CloseIcon, PlusIcon } from '../ui/icons'
import { SectionTitle, surfaceCls } from '../ui/layout'
import { RemoveConfirm } from './RemoveConfirm'
import { SHOPEE_2026, newChannel } from './channelPresets'

const grid = 'grid gap-x-4 gap-y-3 md:grid-cols-2'
const card = `p-4 ${grid} ${surfaceCls}`
const helpCls = 'm-0 text-[12.5px] text-zinc-500'
const linkCls = 'inline-flex min-h-11 items-center gap-1.5 rounded text-[13.5px] font-semibold text-orange-700 hover:underline dark:text-orange-300'

/** Faixas em ordem de preço, para a lista e o cálculo lerem igual. */
const sortTiers = (tiers: ChannelTier[]) => [...tiers].sort((a, b) => a.upToCents - b.upToCents)

function TierRow({ tier, index, onChange, onRemove }: { tier: ChannelTier; index: number; onChange: (t: ChannelTier) => void; onRemove: () => void }) {
  return (
    <li className="grid grid-cols-[repeat(3,minmax(0,1fr))_auto] items-start gap-x-2.5" aria-label={`Faixa ${index + 1}`}>
      <MoneyInput label="Até (R$)" min={1} cents={tier.upToCents} onChange={(upToCents) => onChange({ ...tier, upToCents })} />
      <NumberInput label="Comissão (%)" min={0} max={99} value={tier.commissionPct} onChange={(commissionPct) => onChange({ ...tier, commissionPct })} />
      <MoneyInput label="Taxa fixa" min={0} cents={tier.fixedFeeCents} onChange={(fixedFeeCents) => onChange({ ...tier, fixedFeeCents })} />
      <button
        type="button"
        aria-label={`Remover faixa ${index + 1}`}
        onClick={onRemove}
        className="mt-[23px] grid size-[42px] place-items-center rounded-lg border border-zinc-300 text-zinc-500 transition-colors hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:hover:border-zinc-600 dark:hover:text-zinc-100"
      >
        <CloseIcon size={16} stroke={2} />
      </button>
    </li>
  )
}

export function ChannelRow({ channel }: { channel: SalesChannel }) {
  const { value: c, setValue: setC, recovered, clear, discard } = useDraft(`channel:${channel.id}`, () => channel)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const [saved, setSaved] = useState(false)
  const tiers = c.tiers ?? []
  const hasTiers = tiers.length > 0
  const feePer: ChannelFeePer = c.feePer ?? 'order'
  const set = (patch: Partial<SalesChannel>) => {
    setC({ ...c, ...patch })
    setSaved(false)
  }
  const setTiers = (next: ChannelTier[]) => set({ tiers: next })
  const addTier = () => {
    const last = tiers.length ? Math.max(...tiers.map((t) => t.upToCents)) : 0
    setTiers([...tiers, { upToCents: last + 5000, commissionPct: c.commissionPct, fixedFeeCents: c.fixedFeeCents }])
  }
  return (
    <form
      aria-label={`Canal ${channel.name}`}
      className={card}
      onInput={() => setSaved(false)}
      onSubmit={(e) => {
        e.preventDefault()
        if (focusFirstInvalid(e.currentTarget)) return
        const record = hasTiers ? { ...c, tiers: sortTiers(tiers) } : c
        void repo.channels.save(record).then(() => {
          clear()
          setSaved(true)
        })
      }}
    >
      <div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={discard} /></div>
      <TextInput label="Nome" value={c.name} onChange={(name) => set({ name })} />
      <Field label="Taxa fixa cobrada">
        <select className={inputCls} value={feePer} onChange={(e) => set({ feePer: e.target.value as ChannelFeePer })}>
          <option value="unit">Por unidade vendida</option>
          <option value="order">Uma vez por pedido</option>
        </select>
      </Field>
      <NumberInput
        label={hasTiers ? 'Comissão acima das faixas (%)' : 'Comissão (%)'}
        min={0}
        max={99}
        value={c.commissionPct}
        onChange={(commissionPct) => set({ commissionPct })}
      />
      <MoneyInput
        label={hasTiers ? 'Taxa fixa acima das faixas' : feePer === 'unit' ? 'Taxa fixa por unidade' : 'Taxa fixa por pedido'}
        min={0}
        cents={c.fixedFeeCents}
        onChange={(fixedFeeCents) => set({ fixedFeeCents })}
      />

      <div className="space-y-2 md:col-span-2">
        <p className="m-0 text-[13px] font-medium text-zinc-500">Faixas de preço</p>
        {hasTiers ? (
          <>
            <p className={helpCls}>
              {feePer === 'unit'
                ? 'A comissão e a taxa dependem do preço de cada unidade. Acima da última faixa valem as de cima.'
                : 'A comissão e a taxa dependem do total do pedido. Acima da última faixa valem as de cima.'}
            </p>
            <ol className="m-0 list-none space-y-2.5 p-0">
              {tiers.map((t, i) => (
                <TierRow
                  key={i}
                  tier={t}
                  index={i}
                  onChange={(next) => setTiers(tiers.map((x, j) => (j === i ? next : x)))}
                  onRemove={() => setTiers(tiers.filter((_, j) => j !== i))}
                />
              ))}
            </ol>
          </>
        ) : (
          <p className={helpCls}>Sem faixas: a mesma comissão e taxa em qualquer preço.</p>
        )}
        <div className="flex flex-wrap gap-x-5">
          <button type="button" className={linkCls} onClick={addTier}>
            <PlusIcon size={16} stroke={2} />
            Adicionar faixa de preço
          </button>
          {/shopee/i.test(c.name) && (
            <button type="button" className={linkCls} onClick={() => set({ ...SHOPEE_2026, tiers: SHOPEE_2026.tiers!.map((t) => ({ ...t })) })}>
              Usar faixas da Shopee (2026)
            </button>
          )}
        </div>
        <p className={helpCls}>As taxas mudam: confira no site do marketplace.</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 md:col-span-2">
        <button className={buttonCls}>Salvar</button>
        {!confirmingRemove && <button type="button" className={secondaryButtonCls} onClick={() => setConfirmingRemove(true)}>Remover</button>}
        <p role="status" className="text-sm text-green-800 dark:text-green-300">{saved ? 'Canal salvo.' : ''}</p>
      </div>
      {confirmingRemove && (
        <RemoveConfirm
          label={`Remover ${channel.name}`}
          question={`Remover o canal ${channel.name}? Orçamentos já enviados não mudam. Nos rascunhos que usam ele, você vai escolher outro.`}
          onCancel={() => setConfirmingRemove(false)}
          onConfirm={() => { discard(); void repo.channels.remove(c.id) }}
        />
      )}
    </form>
  )
}

export function ChannelsSection({ channels }: { channels: SalesChannel[] }) {
  return (
    <section className="space-y-4">
      <SectionTitle>Canais de venda</SectionTitle>
      {channels.map((c) => <ChannelRow key={c.id} channel={c} />)}
      <button type="button" className={secondaryButtonCls} onClick={() => void repo.channels.save(newChannel())}>
        <PlusIcon />
        Adicionar canal
      </button>
    </section>
  )
}
