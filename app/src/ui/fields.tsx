import { useId, useState, type ReactNode } from 'react'
import { formatBRL, parseBRL } from '../domain/money'
import { parseBrNumber } from '../stock/importList'

export const inputCls =
  'min-h-[42px] w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base transition-[border-color,box-shadow] duration-150 outline-none placeholder:text-zinc-500/70 hover:border-zinc-400 focus:border-bed-top focus:ring-[3px] focus:ring-orange-300/30 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:border-zinc-600 dark:focus:border-orange-300'
export const buttonCls =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-orange-300 px-4 py-2 font-semibold text-zinc-950 transition-[background-color,transform] duration-150 hover:bg-accent-hover active:translate-y-px disabled:opacity-40'
export const secondaryButtonCls =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-zinc-300 px-4 py-2 font-semibold transition-[background-color,border-color,transform] duration-150 hover:border-zinc-400 hover:bg-zinc-900/5 active:translate-y-px disabled:opacity-40 dark:border-zinc-700 dark:hover:border-zinc-600 dark:hover:bg-white/5'

/**
 * Borda amarela de "confira este campo" (ex.: o arquivo não trouxe o dado). É um contorno, que não mexe no layout,
 * e some com fade quando `on` vira false; com movimento reduzido, some sem animação.
 */
export function highlightCls(on?: boolean): string {
  return `rounded-lg outline-2 outline-offset-4 transition-[outline-color] duration-700 ease-out motion-reduce:transition-none ${on ? 'outline-solid outline-amber-400' : 'outline-solid outline-transparent'}`
}

export function Field({ label, highlight, children }: { label: string; highlight?: boolean; children: ReactNode }) {
  return (
    <label className={`block space-y-1 ${highlight === undefined ? '' : highlightCls(highlight)}`}>
      <span className="text-[13px] font-medium text-zinc-500">{label}</span>
      {children}
    </label>
  )
}

/**
 * Campo de texto. `help` e `error` são opcionais: com `error` o campo fica marcado (aria-invalid) e
 * o formulário pode barrar o envio com focusFirstInvalid.
 */
export function TextInput(props: { id?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; highlight?: boolean; type?: string; autoComplete?: string; autoCapitalize?: string; help?: string; error?: string }) {
  const noteId = useId()
  const note = props.error ?? props.help
  const field = (
    <Field label={props.label} highlight={props.highlight}>
      <input
        id={props.id}
        className={inputCls}
        type={props.type}
        autoComplete={props.autoComplete}
        autoCapitalize={props.autoCapitalize}
        value={props.value}
        placeholder={props.placeholder}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        onChange={(e) => props.onChange(e.target.value)} />
    </Field>
  )
  // Quem pode mostrar ajuda ou erro ganha sempre o mesmo invólucro (o erro aparecer não remonta o input).
  if (props.help === undefined && !('error' in props)) return field
  return (
    <div>
      {field}
      {note && <Note id={noteId} text={note} error={!!props.error} />}
    </div>
  )
}

// "1.250" no Brasil é mil duzentos e cinquenta; parseBrNumber entende milhar e vírgula decimal.
// Negativos e outros formatos caem no Number simples.
const toNumber = (text: string) => parseBrNumber(text) ?? Number(text.replace(',', '.'))
// Mostra com vírgula ("43,31"): com ponto, "1.234" seria lido como mil duzentos e trinta e quatro.
const numText = (n: number) => String(n).replace('.', ',')

type Bounds = { min?: number; max?: number }

const EMPTY_ERROR = 'Preencha este campo.'
const NOT_NUMBER_ERROR = 'Digite um número.'

/** Mensagem curta para valor fora da faixa ("Use um valor a partir de 0."). */
function rangeMessage({ min, max }: Bounds, show: (n: number) => string = (n) => String(n).replace('.', ',')): string {
  if (min !== undefined && max !== undefined) return `Use um valor de ${show(min)} a ${show(max)}.`
  if (min !== undefined) return `Use um valor a partir de ${show(min)}.`
  return `Use um valor até ${show(max ?? 0)}.`
}

const outOfRange = (n: number, { min, max }: Bounds) => (min !== undefined && n < min) || (max !== undefined && n > max)
const clamp = (n: number, { min, max }: Bounds) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n))

/** O que há de errado no texto digitado (vazio, não é número ou fora da faixa), ou undefined. */
function numberIssue(text: string, bounds: Bounds): string | undefined {
  if (text.trim() === '') return EMPTY_ERROR
  const n = toNumber(text)
  if (!Number.isFinite(n)) return NOT_NUMBER_ERROR
  if (outOfRange(n, bounds)) return rangeMessage(bounds)
  return undefined
}

function Note({ id, text, error }: { id: string; text: string; error: boolean }) {
  return <p id={id} className={`mt-1 mb-0 text-[12.5px] ${error ? 'text-danger' : 'text-zinc-500'}`}>{text}</p>
}

/**
 * Campo numérico. Com `min`/`max`, valor fora da faixa não chega ao `onChange`: o campo mostra o
 * erro enquanto se digita e, ao sair dele, encosta no limite. Campo vazio ou que não é número fica
 * marcado como inválido (aria-invalid), para o formulário não dizer que salvou algo que não aparece.
 */
export function NumberInput(props: { label: string; value: number; onChange: (n: number) => void; highlight?: boolean; id?: string; help?: string; error?: string; ariaLabel?: string; min?: number; max?: number }) {
  const [text, setText] = useState(numText(props.value))
  const [seen, setSeen] = useState(props.value)
  const noteId = useId()
  if (seen !== props.value) {
    // Só ressincroniza quando o valor externo muda de fato (não apaga "4," enquanto digita).
    setSeen(props.value)
    if (toNumber(text) !== props.value) setText(numText(props.value))
  }
  const bounds: Bounds = { min: props.min, max: props.max }
  const error = numberIssue(text, bounds) ?? props.error
  const note = error ?? props.help
  const field = (
    <Field label={props.label} highlight={props.highlight}>
      <input
        id={props.id}
        className={inputCls}
        inputMode="decimal"
        value={text}
        aria-label={props.ariaLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        onChange={(e) => {
          setText(e.target.value)
          if (!numberIssue(e.target.value, bounds)) props.onChange(toNumber(e.target.value))
        }}
        onBlur={(e) => {
          if (text.trim() === '') return
          const n = toNumber(text)
          if (!Number.isFinite(n)) return
          const fixed = clamp(n, bounds)
          // Indo direto para o botão de salvar do formulário: deixa o erro à vista, para o formulário
          // barrar o envio, em vez de salvar em silêncio o valor ajustado.
          const to = e.relatedTarget as HTMLElement | null
          if (fixed !== n && to?.tagName === 'BUTTON' && to.getAttribute('type') !== 'button' && to.closest('form') === e.currentTarget.closest('form') && to.closest('form')) return
          if (fixed !== n) {
            // Fora da faixa: encosta no limite e mostra o valor que vale de verdade.
            setText(numText(fixed))
            if (fixed !== props.value) props.onChange(fixed)
          } else if (n !== props.value) {
            // Quem usa o campo ajustou o número (ex.: arredondou): mostra o que ficou valendo.
            setText(numText(props.value))
          }
        }}
      />
    </Field>
  )
  // Sempre o mesmo invólucro: trocar a árvore quando o erro aparece remontaria o input e tiraria o foco.
  return (
    <div>
      {field}
      {note && <Note id={noteId} text={note} error={!!error} />}
    </div>
  )
}

const centsToText = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
const showCents = (cents: number) => (cents === 0 ? '0' : formatBRL(cents))

/** Campo de dinheiro (em centavos). `min`/`max` também em centavos, com o mesmo comportamento do NumberInput. */
export function MoneyInput(props: { label: string; cents: number; onChange: (cents: number) => void; min?: number; max?: number; help?: string }) {
  const [text, setText] = useState(centsToText(props.cents))
  const [seen, setSeen] = useState(props.cents)
  const noteId = useId()
  if (seen !== props.cents) {
    // Só ressincroniza quando o valor externo difere do que está digitado (não reformata enquanto digita).
    setSeen(props.cents)
    if (parseBRL(text) !== props.cents) setText(centsToText(props.cents))
  }
  const bounds: Bounds = { min: props.min, max: props.max }
  const parsed = parseBRL(text)
  const error = text.trim() === '' ? EMPTY_ERROR : parsed === null ? NOT_NUMBER_ERROR : outOfRange(parsed, bounds) ? rangeMessage(bounds, showCents) : undefined
  const note = error ?? props.help
  const field = (
    <Field label={props.label}>
      <input
        className={inputCls}
        inputMode="decimal"
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        onChange={(e) => {
          setText(e.target.value)
          const cents = parseBRL(e.target.value)
          if (cents !== null && !outOfRange(cents, bounds)) props.onChange(cents)
        }}
        onBlur={() => {
          const cents = parseBRL(text)
          if (cents !== null) {
            const fixed = clamp(cents, bounds)
            if (fixed !== props.cents) props.onChange(fixed)
            setText(centsToText(fixed))
          } else setText(centsToText(props.cents))
        }}
      />
    </Field>
  )
  return (
    <div>
      {field}
      {note && <Note id={noteId} text={note} error={!!error} />}
    </div>
  )
}
