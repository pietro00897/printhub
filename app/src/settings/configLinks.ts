/** Âncora da seção Impressoras em Config: `#/config?secao=impressoras` (HashRouter). */
export const PRINTERS_SECTION = 'impressoras'
export const PRINTERS_CONFIG_PATH = `/config?secao=${PRINTERS_SECTION}`

/** Abre Config já na impressora: rola até ela e foca o nome (o `?impressora=` é do aviso de perfis). */
export const printerEditPath = (printerId: string) => `/config?editar=${encodeURIComponent(printerId)}`

/** Parâmetro da rota atual lido do hash (`#/config?x=y`). */
export function hashParam(name: string): string | null {
  const hash = window.location.hash
  const q = hash.indexOf('?')
  return q < 0 ? null : new URLSearchParams(hash.slice(q + 1)).get(name)
}
