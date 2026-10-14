import { useSearchParams } from 'react-router-dom'
import { FilamentsScreen } from '../filaments/FilamentsScreen'
import { SpoolsTab } from './SpoolsTab'

export function StockScreen() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('aba') === 'catalogo' ? 'catalogo' : 'rolos'
  const tabCls = (on: boolean) =>
    `rounded-lg px-4 py-2 ${on ? 'bg-orange-600 font-medium text-white' : 'border border-zinc-300 dark:border-zinc-700'}`
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Estoque</h1>
      <div className="flex gap-2">
        <button type="button" aria-pressed={tab === 'rolos'} className={tabCls(tab === 'rolos')} onClick={() => setParams({}, { replace: true })}>Rolos</button>
        <button type="button" aria-pressed={tab === 'catalogo'} className={tabCls(tab === 'catalogo')} onClick={() => setParams({ aba: 'catalogo' }, { replace: true })}>Catálogo</button>
      </div>
      {tab === 'rolos' ? <SpoolsTab /> : <FilamentsScreen embedded />}
    </div>
  )
}
