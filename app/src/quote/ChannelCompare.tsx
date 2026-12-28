import type { ReactNode } from 'react'
import type { CalcItemsInput } from '../calc/calculateQuoteItems'
import { channelPrices } from '../calc/channelPrices'
import { formatBRL } from '../domain/money'
import type { SalesChannel } from '../domain/types'
import { Chip, listCls } from '../ui/layout'
import { unitPriceText } from './unitText'

/**
 * "Preço por canal": cada canal cadastrado com o preço sugerido (por unidade e do pedido), as taxas e o
 * lucro. Um toque escolhe o canal. Cartões em lista, que cabem em 390 px.
 */
export function ChannelCompare({ input, channels, currentId, units, onPick }: {
  input: CalcItemsInput
  channels: SalesChannel[]
  currentId: string
  /** Unidades do item único (mostra o preço por unidade); null com vários itens. */
  units: number | null
  onPick: (channelId: string) => void
}) {
  const rows = channelPrices(input, channels)
  return (
    <section aria-labelledby="quote-channels" className="mt-7">
      <h2 id="quote-channels" className="mb-1 text-base [font-stretch:108%] [font-weight:650]">Preço por canal</h2>
      <p className="mt-0 mb-3 text-[13px] text-zinc-500">Preço sugerido em cada canal, com as taxas dele. Toque para usar.</p>
      <ul className={`${listCls} m-0 list-none p-0`}>
        {rows.map(({ channel, priceCents, feesCents, profitCents }) => {
          const current = channel.id === currentId
          return (
            <li key={channel.id} className="first:rounded-t-xl last:rounded-b-xl">
              <button
                type="button"
                aria-pressed={current}
                aria-label={`Usar ${channel.name}${priceCents == null ? '' : `: ${formatBRL(priceCents)}, lucro ${formatBRL(profitCents)}`}`}
                disabled={priceCents == null}
                onClick={() => onPick(channel.id)}
                className={`grid min-h-11 w-full grid-cols-3 gap-x-3 gap-y-1 rounded-[inherit] px-4 py-3 text-left transition-colors duration-150 hover:bg-zinc-900/[0.04] focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-white/[0.05] ${current ? 'bg-orange-600/[0.06] dark:bg-orange-300/[0.07]' : ''}`}
              >
                <span className="col-span-3 flex min-w-0 items-center gap-2">
                  <span className="min-w-0 truncate font-semibold">{channel.name}</span>
                  {current && <Chip tone="gold">em uso</Chip>}
                </span>
                {priceCents == null ? (
                  <span className="col-span-3 text-[13px] text-danger">Comissão de 100% ou mais: confira o canal em Config.</span>
                ) : (
                  <>
                    <Cell label="Preço">
                      <b className="num block text-[15px] [font-weight:650]">{formatBRL(priceCents)}</b>
                      {units != null && units > 1 && <small className="num block text-[12px] text-zinc-500">{unitPriceText(priceCents, units)}/un</small>}
                    </Cell>
                    <Cell label="Taxas">
                      <span className="num block text-[15px]">{formatBRL(feesCents)}</span>
                    </Cell>
                    <Cell label={profitCents < 0 ? 'Prejuízo' : 'Lucro'}>
                      <span className={`num block text-[15px] [font-weight:600] ${profitCents < 0 ? 'text-danger' : ''}`}>{formatBRL(Math.abs(profitCents))}</span>
                    </Cell>
                  </>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="min-w-0">
      <span className="block text-[12px] font-medium text-zinc-500">{label}</span>
      {children}
    </span>
  )
}
