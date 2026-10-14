import { formatBRL } from '../domain/money'
import type { Project, ProjectBreakdown } from '../domain/types'
import type { QuoteContext } from '../quote/form'
import { Field, MoneyInput, NumberInput, inputCls } from '../ui/fields'

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="text-xl font-semibold" data-testid={`stat-${label}`}>{value}</div>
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
    <section aria-label="Resumo" className="space-y-3 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
      {b ? (
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Custo" value={formatBRL(b.totalCostCents)} />
          <Stat label="Preço sugerido" value={formatBRL(b.suggestedPriceCents)} />
          <div className="col-span-2">
            {frozen ? (
              <Stat label="Preço combinado" value={formatBRL(b.finalPriceCents)} />
            ) : (
              <MoneyInput label="Preço combinado" cents={b.finalPriceCents} onChange={(finalPriceCents) => set({ finalPriceCents })} />
            )}
            {p.finalPriceCents !== null && !frozen && (
              <button type="button" className="mt-1 text-sm text-orange-600" onClick={() => set({ finalPriceCents: null })}>
                Usar preço sugerido
              </button>
            )}
          </div>
          <Stat label="Lucro" value={`${formatBRL(b.profitCents)} (${b.effectiveMarginPct.toFixed(0)}%)`} />
        </div>
      ) : (
        <p role="alert" className="text-red-600">Não foi possível calcular: cadastre um canal de venda em Config e confira a comissão.</p>
      )}

      <div className="grid gap-3 md:grid-cols-2">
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

      {b && (
        <details>
          <summary className="cursor-pointer text-sm">Detalhamento</summary>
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
          <dl className="mt-2 grid grid-cols-2 gap-1 text-sm">
            <dt>Mão de obra</dt><dd>{formatBRL(b.laborCents)}</dd>
            <dt>Embalagem</dt><dd>{formatBRL(p.packagingCents)}</dd>
            <dt>Frete</dt><dd>{formatBRL(p.shippingCents)}</dd>
            <dt>Taxas do canal</dt><dd>{formatBRL(b.commissionCents)}</dd>
          </dl>
        </details>
      )}
    </section>
  )
}
