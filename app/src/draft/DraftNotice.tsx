import { secondaryButtonCls } from '../ui/fields'

/** Faixa de "Rascunho recuperado": só aparece quando o rascunho veio de uma sessão anterior do app. */
export function DraftNotice({ recovered, onDiscard }: { recovered: boolean; onDiscard: () => void }) {
  if (!recovered) return null
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-zinc-800 dark:border-orange-300/40 dark:bg-orange-300/10 dark:text-zinc-100">
      <span>Rascunho recuperado</span>
      <button type="button" className={secondaryButtonCls} onClick={onDiscard}>Descartar</button>
    </div>
  )
}
