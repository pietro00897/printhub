import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { flushDraft, getDraft, removeDraft, setDraft } from './drafts'

/**
 * Como `useState`, mas o valor vira rascunho: sobrevive a trocar de aba e voltar.
 * - `clear()`: salvou; apaga o rascunho e o valor atual passa a ser a nova base.
 * - `discard()`: descartou; apaga o rascunho e volta ao valor inicial.
 * - `reset(next)`: começar de novo com `next` como base (ex.: "Novo orçamento"); apaga o rascunho.
 * A `key` identifica a tela e o registro (ex.: `quote:new`, `printer:<id>`) e não muda durante a vida da tela.
 * `version` (ex.: o `updatedAt` do registro) invalida um rascunho de uma versão antiga.
 * O valor precisa ser JSON puro (sem File, Date, função) e sem segredos.
 */
export function useDraft<T>(key: string, initial: () => T, opts: { version?: string } = {}) {
  const version = opts.version
  const [boot] = useState(() => {
    const base = initial()
    const baseJson = JSON.stringify(base)
    const hit = getDraft(key, version)
    let value = base
    if (hit) {
      try {
        value = JSON.parse(hit.json) as T
      } catch {
        removeDraft(key)
      }
    }
    return { base, baseJson, value, recovered: !!hit && value !== base && hit.recovered }
  })
  const [value, setValueState] = useState<T>(boot.value)
  const [recovered, setRecovered] = useState(boot.recovered)
  const ref = useRef(boot.value)
  const baseJson = useRef(boot.baseJson)
  const baseValue = useRef(boot.base)

  const persist = useCallback(
    (next: T) => {
      const json = JSON.stringify(next)
      if (json === baseJson.current) removeDraft(key)
      else setDraft(key, json, version)
    },
    [key, version],
  )

  const setValue: Dispatch<SetStateAction<T>> = useCallback(
    (u) => {
      const next = typeof u === 'function' ? (u as (p: T) => T)(ref.current) : u
      ref.current = next
      setValueState(next)
      persist(next)
    },
    [persist],
  )

  const clear = useCallback(() => {
    removeDraft(key)
    baseJson.current = JSON.stringify(ref.current)
    baseValue.current = ref.current
    setRecovered(false)
  }, [key])

  const discard = useCallback(() => {
    removeDraft(key)
    ref.current = baseValue.current
    baseJson.current = JSON.stringify(baseValue.current)
    setValueState(baseValue.current)
    setRecovered(false)
  }, [key])

  const reset = useCallback(
    (next: T) => {
      removeDraft(key)
      ref.current = next
      baseValue.current = next
      baseJson.current = JSON.stringify(next)
      setValueState(next)
      setRecovered(false)
    },
    [key],
  )

  // Ao sair da tela, grava o que ainda estava pendente (a memória já está em dia).
  useEffect(() => () => flushDraft(key), [key])

  return { value, setValue, recovered, clear, discard, reset }
}
