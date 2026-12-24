import { formatBRL } from '../domain/money'
import type { Project, ProjectBreakdown } from '../domain/types'
import type { QuoteContext } from '../quote/form'
import { Field, inputCls } from '../ui/fields'
import { h2Cls } from '../ui/layout'
import { DeferredMoneyInput, DeferredNumberInput } from './DeferredField'

// A placa grafite é escura nos dois temas, por isso as cores internas usam os tokens fixos graphite-*.
function Stat({ label, value, tone }: { label: string; value: string; tone?: 'profit' | 'loss' }) {
  const color = tone === 'profit' ? 'text-orange-300' : tone === 'loss' ? 'text-graphite-loss' : 'text-graphite-ink'
  return (
    <div>
      <div className="text-[13px] text-graphite-muted">{label}</div>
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
        className="rounded-2xl border border-plate-edge bg-plate p-5 text-graphite-ink shadow-plate"
      >
        {b ? (
          <>
            <div className="text-[13px] text-graphite-muted">Preço combinado</div>
            <div className="num text-[44px] leading-none font-[720] md:text-[52px]" data-testid="stat-Preço combinado">{formatBRL(b.finalPriceCents)}</div>
            <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-plate-edge pt-4">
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
          <p role="alert" className="text-graphite-loss">Não foi possível calcular: cadastre um canal de venda em Config e confira a comissão.</p>
        )}
      </section>

      <section aria-label="Valores do projeto" className="space-y-3">
        <h2 className={h2Cls}>Valores</h2>
        <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
          {b && !frozen && (
            <div className="md:col-span-2">
              <DeferredMoneyInput label="Preço combinado" min={0} cents={b.finalPriceCents} onCommit={(finalPriceCents) => set({ finalPriceCents })} />
              {p.finalPriceCents !== null && (
                <button type="button" className="mt-1 text-sm font-semibold text-orange-700 dark:text-orange-300" onClick={() => set({ finalPriceCents: null })}>
                  Usar preço sugerido
                </button>
              )}
            </div>
          )}
          {/* Os campos guardam o texto digitado e gravam na pausa ou ao sair: gravar a cada tecla fazia o valor "pular". */}
          <DeferredNumberInput label="Horas de mão de obra" min={0} value={p.laborHours} onCommit={(laborHours) => set({ laborHours })} />
          <DeferredMoneyInput label="Embalagem" min={0} cents={p.packagingCents} onCommit={(packagingCents) => set({ packagingCents })} />
          <DeferredMoneyInput label="Frete" min={0} cents={p.shippingCents} onCommit={(shippingCents) => set({ shippingCents })} />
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
