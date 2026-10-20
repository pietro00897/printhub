import { useSearchParams } from 'react-router-dom'
import { FilamentsScreen } from '../filaments/FilamentsScreen'
import { PageHeader } from '../ui/layout'
import { SpoolsTab } from './SpoolsTab'

export function StockScreen() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('aba') === 'catalogo' ? 'catalogo' : 'rolos'
  const tabCls = (on: boolean) =>
    `min-h-10 rounded-[10px] px-4 py-2 font-semibold transition-colors duration-150 ${on ? 'bg-orange-300 text-zinc-950' : 'border border-zinc-300 hover:border-zinc-400 hover:bg-zinc-900/5 dark:border-zinc-700 dark:hover:border-zinc-600 dark:hover:bg-white/5'}`
  return (
    <div className="space-y-4">
      <PageHeader title="Estoque" />
      <div className="flex gap-2">
        <button type="button" aria-pressed={tab === 'rolos'} className={tabCls(tab === 'rolos')} onClick={() => setParams({}, { replace: true })}>Rolos</button>
        <button type="button" aria-pressed={tab === 'catalogo'} className={tabCls(tab === 'catalogo')} onClick={() => setParams({ aba: 'catalogo' }, { replace: true })}>Catálogo</button>
      </div>
      {tab === 'rolos' ? <SpoolsTab /> : <FilamentsScreen embedded />}
    </div>
  )
}
