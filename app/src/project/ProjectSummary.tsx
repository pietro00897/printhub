import { formatBRL } from '../domain/money'
import type { Project, ProjectBreakdown } from '../domain/types'
import type { QuoteContext } from '../quote/form'
import { Field, MoneyInput, NumberInput, inputCls } from '../ui/fields'
import { h2Cls } from '../ui/layout'

// A placa grafite é escura nos dois temas, por isso as cores internas são fixas.
function Stat({ label, value, tone }: { label: string; value: string; tone?: 'profit' | 'loss' }) {
  const color = tone === 'profit' ? 'text-[#E0B04F]' : tone === 'loss' ? 'text-[#F2867B]' : 'text-[#EEF0EC]'
  return (
    <div>
      <div className="text-[13px] text-[#A9B1B8]">{label}</div>
      <div className={`num text-xl font-[650] ${color}`} data-testid={`stat-${label}`}>{value}</div>
    </div>
  )
}

export function ProjectSummary(props: {
  project: Project
  ctx: QuoteContext
  breakdown: ProjectBreakdown | null
  frozen: boolean
  onChange: (patch: (current: Project) => Project) => void
}) {
  const { project: p, ctx, breakdown: b, frozen } = props
  const set = (patch: Partial<Project>) => props.onChange((cur) => ({ ...cur, ...patch }))
  const snap = p.snapshot
  const channelName = snap?.channelName ?? ctx.channels.find((c) => c.id === p.channelId)?.name ?? ''

  return (
    <div className="space-y-5">
      <section
        aria-label="Resumo"
        className="rounded-2xl border border-[#3A434C] bg-[#20262C] p-5 text-[#EEF0EC] shadow-[0_1px_2px_rgb(30_35_40/0.06),0_8px_24px_-12px_rgb(30_35_40/0.18)] dark:border-[#46505A] dark:bg-zinc-900"
      >
        {b ? (
          <>
            <div className="text-[13px] text-[#A9B1B8]">Preço combinado</div>
            <div className="num text-[44px] leading-none font-[720] md:text-[52px]" data-testid="stat-Preço combinado">{formatBRL(b.finalPriceCents)}</div>
            <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[#3A434C] pt-4 dark:border-[#46505A]">
              <Stat label="Custo" value={formatBRL(b.totalCostCents)} />
              <Stat label="Preço sugerido" value={formatBRL(b.suggestedPriceCents)} />
              <Stat
                label="Lucro"
                value={`${formatBRL(b.profitCents)} (${b.effectiveMarginPct.toFixed(0)}%)`}
                tone={b.profitCents < 0 ? 'loss' : 'profit'}
              />
            </div>
          </>
        ) : (
          <p role="alert" className="text-[#F2867B]">Não foi possível calcular: cadastre um canal de venda em Config e confira a comissão.</p>
        )}
      </section>

      <section aria-label="Valores do projeto" className="space-y-3">
        <h2 className={h2Cls}>Valores</h2>
        <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
          {b && !frozen && (
            <div className="md:col-span-2">
              <MoneyInput label="Preço combinado" cents={b.finalPriceCents} onChange={(finalPriceCents) => set({ finalPriceCents })} />
              {p.finalPriceCents !== null && (
                <button type="button" className="mt-1 text-sm font-semibold text-orange-700 dark:text-orange-300" onClick={() => set({ finalPriceCents: null })}>
                  Usar preço sugerido
                </button>
              )}
            </div>
          )}
          <NumberInput label="Horas de mão de obra" value={p.laborHours} onChange={(laborHours) => set({ laborHours })} />
          <MoneyInput label="Embalagem" cents={p.packagingCents} onChange={(packagingCents) => set({ packagingCents })} />
          <MoneyInput label="Frete" cents={p.shippingCents} onChange={(shippingCents) => set({ shippingCents })} />
          <Field label="Canal">
            <select className={inputCls} value={p.channelId} onChange={(e) => set({ channelId: e.target.value })}>
              {ctx.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              {!ctx.channels.some((c) => c.id === p.channelId) && <option value={p.channelId}>{channelName || 'Sem canal'}</option>}
            </select>
          </Field>
        </div>
      </section>

      {b && (
        <details className="border-t border-zinc-300 pt-3 dark:border-zinc-700">
          <summary className="cursor-pointer font-semibold">Detalhamento</summary>
          <ul className="mt-2 space-y-1 text-sm">
            {p.parts.map((part) => {
              const pb = b.parts.find((x) => x.partId === part.id)
              if (!pb) return null
              return (
                <li key={part.id}>
                  {part.name}: filamento {formatBRL(pb.filamentCents)}, energia {formatBRL(pb.energyCents)}, desgaste {formatBRL(pb.wearCents)}, custo {formatBRL(pb.costCents)}
                </li>
              )
            })}
          </ul>
          <dl className="mt-2 grid max-w-sm grid-cols-2 gap-1 text-sm">
            <dt>Mão de obra</dt><dd className="num">{formatBRL(b.laborCents)}</dd>
            <dt>Embalagem</dt><dd className="num">{formatBRL(p.packagingCents)}</dd>
            <dt>Frete</dt><dd className="num">{formatBRL(p.shippingCents)}</dd>
            <dt>Taxas do canal</dt><dd className="num">{formatBRL(b.commissionCents)}</dd>
          </dl>
        </details>
      )}
    </div>
  )
}
