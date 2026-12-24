/**
 * Foca o primeiro campo marcado como inválido (aria-invalid) dentro do formulário e diz se achou.
 * Use no onSubmit para não salvar (nem dizer que salvou) com um campo vazio ou fora da faixa na tela.
 */
export function focusFirstInvalid(form: HTMLFormElement): boolean {
  const bad = form.querySelector<HTMLElement>('[aria-invalid="true"]')
  bad?.focus()
  return !!bad
}
