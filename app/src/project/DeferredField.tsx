import { useCallback, useEffect, useRef, useState } from 'react'
import { MoneyInput, NumberInput } from '../ui/fields'

/** Espera de digitação antes de salvar no banco. */
const COMMIT_DELAY_MS = 600

/**
 * Campo que salva no banco sem "pular" ao digitar rápido. O valor digitado fica aqui enquanto o campo está em foco
 * (e até o banco devolver o valor salvo); grava após uma pausa na digitação e ao sair do campo.
 * Antes, cada tecla gravava no banco e a resposta atrasada da gravação anterior reescrevia o texto no meio da digitação.
 */
function useDeferred<T>(value: T, onCommit: (v: T) => void) {
  const [local, setLocal] = useState<{ v: T } | null>(null)
  const [focused, setFocused] = useState(false)
  /** Há valor digitado ainda não gravado. */
  const [dirty, setDirty] = useState(false)
  const pending = useRef<{ v: T } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const commitRef = useRef(onCommit)
  useEffect(() => {
    commitRef.current = onCommit
  })

  const [seen, setSeen] = useState(value)
  // fora do foco e sem gravação pendente: quando o banco devolve um valor (o salvo ou outro, ex.: "Usar preço sugerido"), volta a segui-lo
  if (!Object.is(seen, value)) {
    setSeen(value)
    if (!focused && !dirty) setLocal(null)
  } else if (local !== null && !focused && !dirty && Object.is(value, local.v)) setLocal(null)

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    const p = pending.current
    pending.current = null
    setDirty(false)
    if (p) commitRef.current(p.v)
  }, [])
  const change = useCallback((v: T) => {
    pending.current = { v }
    setLocal({ v })
    setDirty(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, COMMIT_DELAY_MS)
  }, [flush])
  // saiu da tela com gravação pendente: grava
  useEffect(() => () => flush(), [flush])

  return {
    shown: local ? local.v : value,
    change,
    onFocus: () => setFocused(true),
    onBlur: () => {
      setFocused(false)
      flush()
    },
  }
}

/** Dinheiro (centavos) que grava no banco na pausa da digitação ou ao sair do campo. */
export function DeferredMoneyInput({ label, cents, min, onCommit }: { label: string; cents: number; min?: number; onCommit: (cents: number) => void }) {
  const d = useDeferred(cents, onCommit)
  return (
    <div className="contents" onFocus={d.onFocus} onBlur={d.onBlur}>
      <MoneyInput label={label} min={min} cents={d.shown} onChange={d.change} />
    </div>
  )
}

/** Número que grava no banco na pausa da digitação ou ao sair do campo. */
export function DeferredNumberInput({ label, value, min, onCommit }: { label: string; value: number; min?: number; onCommit: (n: number) => void }) {
  const d = useDeferred(value, onCommit)
  return (
    <div className="contents" onFocus={d.onFocus} onBlur={d.onBlur}>
      <NumberInput label={label} min={min} value={d.shown} onChange={d.change} />
    </div>
  )
}
