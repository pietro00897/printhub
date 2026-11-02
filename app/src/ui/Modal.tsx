import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * Janela modal: tela cheia no celular, centrada a partir de 768 px. Prende o foco, fecha com Esc
 * e devolve o foco a quem a abriu. `className` define a largura no PC (ex.: `md:w-[min(960px,calc(100vw-64px))]`).
 */
export function Modal({
  labelledBy,
  describedBy,
  onClose,
  initialFocus,
  className = '',
  children,
}: {
  labelledBy: string
  describedBy?: string
  onClose: () => void
  initialFocus?: RefObject<HTMLElement | null>
  className?: string
  children: ReactNode
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    const target = initialFocus?.current ?? panel?.querySelector<HTMLElement>(FOCUSABLE) ?? panel
    target?.focus()
    return () => previous?.focus?.()
  }, [initialFocus])

  // Trava a rolagem da página enquanto a janela está aberta.
  useEffect(() => {
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'
    return () => {
      root.style.overflow = previous
    }
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const panel = panelRef.current
      if (!panel) return
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)] // jsdom não calcula layout: sem filtro de visibilidade
      if (!items.length) {
        e.preventDefault()
        panel.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (!panel.contains(active)) {
        e.preventDefault()
        first.focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-[rgb(20_24_28/0.55)] md:items-center md:p-6">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        tabIndex={-1}
        className={`flex h-dvh w-full flex-col overflow-hidden bg-white outline-none md:h-auto md:max-h-[90dvh] md:rounded-xl md:border md:border-zinc-300 lg:max-h-[85dvh] dark:bg-zinc-900 md:dark:border-zinc-700 ${className}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
