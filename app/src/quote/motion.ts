/** Guardas de movimento: jsdom e navegadores antigos não têm Web Animations nem matchMedia. */
export const canAnimate = (): boolean => typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function'

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const EASE_OUT = 'cubic-bezier(.16,1,.3,1)'
export const EASE_PRINT = 'cubic-bezier(.45,0,.2,1)'

let savedFlashUntil = 0

/** Salvar um orçamento novo troca a rota e remonta a tela: o aviso "Salvo" continua na nova montagem. */
export function flashSavedOnNextMount() {
  savedFlashUntil = Date.now() + 1800
}
export const flashUntil = () => savedFlashUntil
