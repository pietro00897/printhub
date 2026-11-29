import { useState } from 'react'
import { inputCls } from './fields'

/** Peças compartilhadas pelas linhas de importação (arquivos e lista de estoque). */
export const captionCls = 'mb-1 block text-[13px] text-zinc-500 @4xl:hidden'
export const removeCls =
  'grid size-11 shrink-0 place-items-center rounded-lg border border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:hover:text-zinc-100'

/** Quantidade de 1 a 999: deixa apagar enquanto digita e volta ao valor válido ao sair do campo. */
export function QuantityInput({ label, value, disabled, onChange }: { label: string; value: number; disabled: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (Number(text) !== value) setText(String(value))
  }
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      className={inputCls}
      value={text}
      disabled={disabled}
      onChange={(ev) => {
        const digits = ev.target.value.replace(/\D/g, '')
        setText(digits)
        if (digits) onChange(Math.min(999, Math.max(1, Number(digits))))
      }}
      onBlur={() => setText(String(value))}
    />
  )
}
