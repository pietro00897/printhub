/** Campo que recebe o foco ao abrir uma linha: o seletor de filamento quando falta escolher, senão o primeiro campo de texto. */
export function firstFieldOf(el: ParentNode | null | undefined): HTMLElement | null {
  if (!el) return null
  return el.querySelector<HTMLElement>('select[aria-invalid="true"]') ?? el.querySelector<HTMLElement>('input') ?? el.querySelector<HTMLElement>('select')
}
