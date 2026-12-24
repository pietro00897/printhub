import type { ReactNode } from 'react'
import { toneCls, type Tone } from './tones'

/** Título de tela: 30px (26px no celular), peso 680, largura 112%. */
export const h1Cls = 'text-[26px] leading-[1.1] font-[680] tracking-[-0.02em] [font-stretch:112%] text-balance md:text-3xl'
export const h2Cls = 'text-base font-[650] [font-stretch:108%]'

/** Cabeçalho de tela: mais espaço acima que abaixo; ação principal à direita. */
export function PageHeader({ title, action }: { title: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3 md:pt-4">
      <h1 className={`min-w-0 ${h1Cls}`}>{title}</h1>
      {action}
    </div>
  )
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className={h2Cls}>{children}</h2>
}

/** Superfície única de lista: linhas separadas por divisórias finas. */
export const listCls =
  'divide-y divide-zinc-300 rounded-xl border border-zinc-300 bg-white dark:divide-zinc-700 dark:border-zinc-700 dark:bg-zinc-900'
export const rowCls = 'px-4 py-3 first:rounded-t-xl last:rounded-b-xl'
export const rowLinkCls =
  'block min-w-0 rounded-[inherit] transition-colors duration-150 hover:bg-zinc-900/[0.04] focus-visible:-outline-offset-2 dark:hover:bg-white/[0.05]'
/** Superfície avulsa (formulário, bloco de conteúdo) sem sombra. */
export const surfaceCls = 'rounded-xl border border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-900'
/** Diálogo inline: borda dourada fina, fundo de superfície. */
export const dialogCls = 'rounded-xl border border-orange-600 bg-white dark:border-orange-300 dark:bg-zinc-900'

export const errorCls = 'text-sm text-danger'
export const noticeCls = 'rounded-lg bg-amber-100 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200'

export function EmptyState({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-dashed border-zinc-400 px-4 py-4 text-zinc-500 dark:border-zinc-600">
      {/* base de 16rem: em tela estreita o texto ocupa a linha toda e os botões descem */}
      <p className="min-w-0 flex-[1_1_16rem]">{children}</p>
      {action}
    </div>
  )
}

export function Chip({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${toneCls[tone]}`}>
      {children}
    </span>
  )
}

/** Amostra redonda com a cor real do filamento. */
export function Swatch({ color, size = 20 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(0_0_0/0.28)] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.3)]"
      style={{ width: size, height: size, background: color }}
    />
  )
}

/** Barra fina de peso restante: cor do filamento com contorno; vermelha quando baixo. */
export function WeightBar({ pct, color, low, label }: { pct: number; color: string; low?: boolean; label: string }) {
  const clamped = Math.max(0, Math.min(100, pct))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped}
      className="h-2 rounded-full bg-zinc-200 dark:bg-zinc-700"
    >
      {clamped > 0 && <div
        className="h-full rounded-full shadow-[0_0_0_1px_rgb(0_0_0/0.35)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.4)]"
        style={{ width: `${clamped}%`, background: low ? 'var(--color-danger)' : color }}
      />}
    </div>
  )
}
