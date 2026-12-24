import { useId, useState, type ReactNode } from 'react'
import { parseBRL } from '../domain/money'
import { parseBrNumber } from '../stock/importList'

export const inputCls =
  'min-h-[42px] w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-zinc-500/70 hover:border-zinc-400 focus:border-bed-top focus:ring-[3px] focus:ring-orange-300/30 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-zinc-600 dark:focus:border-orange-300'
export const buttonCls =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-orange-300 px-4 py-2 font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-accent-hover active:translate-y-px disabled:opacity-40'
export const secondaryButtonCls =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-zinc-300 px-4 py-2 font-semibold transition-[background-color,border-color,transform] duration-150 hover:border-zinc-400 hover:bg-zinc-900/5 active:translate-y-px disabled:opacity-40 dark:border-zinc-700 dark:hover:border-zinc-600 dark:hover:bg-white/5'

export function Field({ label, highlight, children }: { label: string; highlight?: boolean; children: ReactNode }) {
  return (
    <label className={`block space-y-1 ${highlight ? 'rounded-lg p-1 ring-2 ring-amber-400' : ''}`}>
      <span className="text-[13px] font-medium text-zinc-500">{label}</span>
      {children}
    </label>
  )
}

export function TextInput(props: { id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; highlight?: boolean; type?: string; autoComplete?: string; autoCapitalize?: string }) {
  return (
    <Field label={props.label} highlight={props.highlight}>
      <input
        id={props.id}
        className={inputCls}
        type={props.type}
        autoComplete={props.autoComplete}
        autoCapitalize={props.autoCapitalize}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)} />
    </Field>
  )
}

// "1.250" no Brasil é mil duzentos e cinquenta; parseBrNumber entende milhar e vírgula decimal.
// Negativos e outros formatos caem no Number simples.
const toNumber = (text: string) => parseBrNumber(text) ?? Number(text.replace(',', '.'))

export function NumberInput(props: { label: string; value: number; onChange: (n: number) => void; highlight?: boolean; id?: string; help?: string; error?: string; ariaLabel?: string }) {
  const [text, setText] = useState(String(props.value))
  const [seen, setSeen] = useState(props.value)
  const noteId = useId()
  if (seen !== props.value) {
    // Só ressincroniza quando o valor externo muda de fato (não apaga "4," enquanto digita).
    setSeen(props.value)
    if (toNumber(text) !== props.value) setText(String(props.value))
  }
  const note = props.error ?? props.help
  const field = (
    <Field label={props.label} highlight={props.highlight}>
      <input
        id={props.id}
        className={inputCls}
        inputMode="decimal"
        value={text}
        aria-label={props.ariaLabel}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        onChange={(e) => {
          setText(e.target.value)
          const n = toNumber(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(n)) props.onChange(n)
        }}
      />
    </Field>
  )
  if (!note) return field
  return (
    <div>
      {field}
      <p id={noteId} className={`mt-1 mb-0 text-[12.5px] ${props.error ? 'text-danger' : 'text-zinc-500'}`}>{note}</p>
    </div>
  )
}

const centsToText = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

export function MoneyInput(props: { label: string; cents: number; onChange: (cents: number) => void }) {
  const [text, setText] = useState(centsToText(props.cents))
  const [seen, setSeen] = useState(props.cents)
  if (seen !== props.cents) {
    // Só ressincroniza quando o valor externo difere do que está digitado (não reformata enquanto digita).
    setSeen(props.cents)
    if (parseBRL(text) !== props.cents) setText(centsToText(props.cents))
  }
  return (
    <Field label={props.label}>
      <input
        className={inputCls}
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const cents = parseBRL(e.target.value)
          if (cents !== null) props.onChange(cents)
        }}
        onBlur={() => {
          const cents = parseBRL(text)
          if (cents !== null) {
            if (cents !== props.cents) props.onChange(cents)
            setText(centsToText(cents))
          } else setText(centsToText(props.cents))
        }}
      />
    </Field>
  )
}
