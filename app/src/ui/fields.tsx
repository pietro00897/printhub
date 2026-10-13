import { useState, type ReactNode } from 'react'
import { parseBRL } from '../domain/money'

export const inputCls =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base dark:border-zinc-700 dark:bg-zinc-900'
export const buttonCls = 'rounded-lg bg-orange-600 px-4 py-2 font-medium text-white disabled:opacity-40'
export const secondaryButtonCls = 'rounded-lg border border-zinc-300 px-4 py-2 disabled:opacity-40 dark:border-zinc-700'

export function Field({ label, highlight, children }: { label: string; highlight?: boolean; children: ReactNode }) {
  return (
    <label className={`block space-y-1 ${highlight ? 'rounded-lg p-1 ring-2 ring-amber-400' : ''}`}>
      <span className="text-sm text-zinc-500">{label}</span>
      {children}
    </label>
  )
}

export function TextInput(props: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; highlight?: boolean; type?: string; autoComplete?: string; autoCapitalize?: string }) {
  return (
    <Field label={props.label} highlight={props.highlight}>
      <input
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

const toNumber = (text: string) => Number(text.replace(',', '.'))

export function NumberInput(props: { label: string; value: number; onChange: (n: number) => void; highlight?: boolean }) {
  const [text, setText] = useState(String(props.value))
  const [seen, setSeen] = useState(props.value)
  if (seen !== props.value) {
    // Só ressincroniza quando o valor externo muda de fato (não apaga "4," enquanto digita).
    setSeen(props.value)
    if (toNumber(text) !== props.value) setText(String(props.value))
  }
  return (
    <Field label={props.label} highlight={props.highlight}>
      <input
        className={inputCls}
        inputMode="decimal"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const n = toNumber(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(n)) props.onChange(n)
        }}
      />
    </Field>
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
