import { useState } from 'react'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import { formatBRL } from '../domain/money'
import { MODELS_NOTE, PRINTER_MODELS, findModel, printerFromModel } from '../printers/printerModels'
import { Field, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { dialogCls } from '../ui/layout'

const BRANDS = [...new Set(PRINTER_MODELS.map((m) => m.brand))]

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
      <Field label="Modelo">
        <select className={inputCls} value={modelId} onChange={(e) => setModelId(e.target.value)} autoFocus>
          <option value="">Escolha o modelo</option>
          {BRANDS.map((b) => (
            <optgroup key={b} label={b}>
              {PRINTER_MODELS.filter((m) => m.brand === b).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </optgroup>
          ))}
        </select>
      </Field>
      {model && (
        <p className="m-0 text-[12.5px] text-zinc-500">
          <span className="num">{model.powerW} W</span> · <span className="num">{formatBRL(model.purchaseCents)}</span> · <span className="num">{model.lifeHours} h</span> de vida útil. {MODELS_NOTE}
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
