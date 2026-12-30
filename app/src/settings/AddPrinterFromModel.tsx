import { useState } from 'react'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import { formatBRL } from '../domain/money'
import { PrinterModelPicker } from '../printers/PrinterModelPicker'
import { MODELS_NOTE, findModel, modelDetails, printerFromModel } from '../printers/printerModels'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { dialogCls } from '../ui/layout'

/**
 * "Escolher modelo": cadastra uma impressora com os valores típicos do modelo (potência, preço
 * pago, vida útil), que a pessoa ajusta no formulário que aparece na lista.
 */
export function AddPrinterFromModel({ hasAgent }: { hasAgent: boolean }) {
  const [open, setOpen] = useState(false)
  const [modelId, setModelId] = useState('')
  const model = findModel(modelId)
  if (!open) {
    return <button type="button" className={secondaryButtonCls} onClick={() => setOpen(true)}>Escolher modelo</button>
  }
  return (
    <div role="group" aria-label="Escolher modelo de impressora" className={`w-full space-y-3 p-3 ${dialogCls}`}>
      <PrinterModelPicker value={modelId} onChange={setModelId} maxHeight autoFocus />
      {model && (
        <p className="m-0 text-[12.5px] text-zinc-500">
          {modelDetails(model)} Preço típico <span className="num">{formatBRL(model.purchaseCents)}</span>, vida útil de <span className="num">{model.lifeHours} h</span>. {MODELS_NOTE}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonCls}
          disabled={!model}
          onClick={() => {
            if (!model) return
            void repo.printers.save(printerFromModel(model, newId(), hasAgent)).then(() => {
              setOpen(false)
              setModelId('')
            })
          }}
        >
          Adicionar {model ? model.name : 'impressora'}
        </button>
        <button type="button" className={secondaryButtonCls} onClick={() => { setOpen(false); setModelId('') }}>Cancelar</button>
      </div>
    </div>
  )
}
