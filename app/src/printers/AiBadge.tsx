import type { AiState } from '../domain/types'

const fmtScore = (n: number): string => n.toFixed(2).replace('.', ',')

/** Cor pela faixa do score: baixo verde, médio âmbar, alto vermelho. */
function scoreColor(score: number): string {
  if (score >= 0.6) return 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
  if (score >= 0.3) return 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
  return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
}

const OFF = 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'

function aiBadgeLabel(state: AiState | undefined, score: number | null): string {
  switch (state) {
    case 'warming': return 'IA: aquecendo'
    case 'watching': return score != null ? `IA: observando · ${fmtScore(score)}` : 'IA: observando'
    case 'alert': return score != null ? `IA: alerta! · ${fmtScore(score)}` : 'IA: alerta!'
    case 'error': return 'IA: com erro'
    default: return 'IA: desligada'
  }
}

export function AiBadge({ state, score }: { state: AiState | undefined; score: number | null }) {
  const off = !state || state === 'off'
  const color = off || state === 'warming' ? OFF : state === 'error' ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300' : state === 'alert' ? scoreColor(Math.max(score ?? 0, 0.6)) : scoreColor(score ?? 0)
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${color}`}>{aiBadgeLabel(state, score)}</span>
}
