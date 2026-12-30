import { useEffect, useRef } from 'react'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { dialogCls } from '../ui/layout'

/** Confirmação inline de remoção (impressora, canal): o foco vai para "Cancelar". */
export function RemoveConfirm({ label, question, onConfirm, onCancel }: { label: string; question: string; onConfirm: () => void; onCancel: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancelRef.current?.focus() }, [])
  return (
    <div role="alertdialog" aria-label={label} className={`space-y-2 p-3 md:col-span-2 ${dialogCls}`}>
      <p className="text-sm">{question}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonCls} onClick={onConfirm}>Confirmar remoção</button>
        <button ref={cancelRef} type="button" className={secondaryButtonCls} onClick={onCancel}>Cancelar</button>
      </div>
    </div>
  )
}
