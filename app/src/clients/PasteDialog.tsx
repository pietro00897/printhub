import { useId, useMemo, useState } from 'react'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { errorCls } from '../ui/layout'
import { Modal } from '../ui/Modal'
import { addClients, parseNames } from './clients'

/** Colar a lista (um cliente por linha): todos entram em Orçamento, no fim, na ordem colada. */
export function PasteDialog({ existing, onClose }: { existing: string[]; onClose: () => void }) {
  const titleId = useId()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const names = useMemo(() => parseNames(text, existing), [text, existing])
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).length
  const ignored = lines - names.length
  return (
    <Modal labelledBy={titleId} onClose={onClose} className="md:w-[min(520px,calc(100vw-64px))]">
      <div className="space-y-3 overflow-y-auto px-4 py-4">
        <h2 id={titleId} className="text-lg font-[650] [font-stretch:108%]">Colar lista de clientes</h2>
        <label className="block space-y-1">
          <span className="text-[13px] font-medium text-zinc-500">Um cliente por linha</span>
          <textarea className={inputCls} rows={10} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <p aria-live="polite" className="text-sm text-zinc-500">
          {names.length} {names.length === 1 ? 'será adicionado' : 'serão adicionados'}
          {ignored > 0 && ` · ${ignored} repetido${ignored === 1 ? '' : 's'} ignorado${ignored === 1 ? '' : 's'}`}. Entram em Orçamento, no fim da lista.
        </p>
        {error && <p role="alert" className={errorCls}>{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className={secondaryButtonCls} onClick={onClose}>Cancelar</button>
          <button
            type="button"
            className={buttonCls}
            disabled={names.length === 0}
            onClick={() => {
              addClients(names).then(onClose, () => setError('Não consegui salvar. Tente de novo.'))
            }}
          >
            Adicionar {names.length}
          </button>
        </div>
      </div>
    </Modal>
  )
}
