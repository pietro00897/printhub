import { useState } from 'react'
import { inputCls } from './fields'

/** Peças compartilhadas pelas linhas de importação (arquivos e lista de estoque). */
export const captionCls = 'mb-1 block text-[13px] text-zinc-500 @4xl:hidden'
/** Grade da linha da prévia na faixa de tabela e do cabeçalho que a acompanha. */
export const previewTableCols = '@4xl:grid-cols-[6.5rem_minmax(0,1fr)_4.5rem_6rem_7rem_9rem_2.75rem]'
/** Campo em que o leitor ficou em dúvida (não é erro: borda âmbar, sem aria-invalid). */
export const DOUBT_FIELD_CLS =
  'data-[uncertain]:border-2 data-[uncertain]:border-amber-700 data-[uncertain]:bg-amber-50 data-[uncertain]:text-zinc-950 dark:data-[uncertain]:border-amber-400 dark:data-[uncertain]:bg-amber-950/40 dark:data-[uncertain]:text-zinc-100'
export const removeCls =
  'grid size-11 shrink-0 place-items-center rounded-lg border border-zinc-300 text-zinc-500 hover:border-zinc-400 hover:text-zinc-900 dark:border-zinc-700 dark:hover:text-zinc-100'

/** Quantidade de 1 a 999: deixa apagar enquanto digita e volta ao valor válido ao sair do campo. */
export function QuantityInput({ label, value, disabled, invalid, describedBy, uncertain, onChange }: { label: string; value: number; disabled: boolean; invalid?: boolean; describedBy?: string; uncertain?: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (Number(text) !== value) setText(String(value))
  }
  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      data-uncertain={(uncertain && !invalid) || undefined}
      inputMode="numeric"
      className={`${inputCls} aria-invalid:border-danger ${DOUBT_FIELD_CLS}`}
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
