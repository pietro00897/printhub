import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { setPendingFiles } from '../quote/pendingFiles'
import { secondaryButtonCls } from '../ui/fields'
import { PageHeader } from '../ui/layout'
import { SlicedPickerView } from './SlicedPicker'
import { useSlicedFiles } from './useSlicedFiles'

/** Rota `/fatiados`: lista dos fatiados recentes; "Criar orçamento" leva os arquivos baixados ao orçamento novo. */
export function SlicedScreen() {
  const navigate = useNavigate()
  const sliced = useSlicedFiles()
  const [downloading, setDownloading] = useState(false)
  const canRefresh = sliced.status === 'ready'
  return (
    <div>
      <PageHeader
        title="Fatiados recentes"
        action={
          canRefresh ? (
            <button type="button" className={secondaryButtonCls} disabled={sliced.refreshing || downloading} aria-busy={sliced.refreshing || undefined} onClick={sliced.reload}>
              {sliced.refreshing ? 'Atualizando…' : 'Atualizar'}
            </button>
          ) : undefined
        }
      />
      <p className="mt-1 mb-4 text-sm text-zinc-500">
        O que o agente do PrintHub no seu computador copiou do fatiador, do mais novo ao mais antigo. Marque um ou mais para orçar.
      </p>
      <SlicedPickerView
        sliced={sliced}
        variant="bar"
        onBusyChange={setDownloading}
        actionLabel={() => 'Criar orçamento'}
        multiHint="cada um vira um item"
        onDone={(files) => {
          setPendingFiles(files)
          navigate('/')
        }}
      />
    </div>
  )
}
