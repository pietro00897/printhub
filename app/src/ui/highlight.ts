/**
 * Borda amarela de "confira este campo" (ex.: o arquivo não trouxe o dado). É um contorno, que não mexe no layout,
 * e some com fade quando `on` vira false; com movimento reduzido, some sem animação.
 */
export function highlightCls(on?: boolean): string {
  return `rounded-lg outline-2 outline-offset-4 transition-[outline-color] duration-700 ease-out motion-reduce:transition-none ${on ? 'outline-solid outline-amber-400' : 'outline-solid outline-transparent'}`
}
