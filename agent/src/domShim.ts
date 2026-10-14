import { DOMParser as XmlDomParser } from '@xmldom/xmldom'

/**
 * O leitor de 3MF do app usa `DOMParser`, que o Node não tem. Instala um equivalente (xmldom)
 * quando ele não existe. Deve ser chamado antes de `parseSlicedFile`.
 */
export function installDomShim(): void {
  if (typeof globalThis.DOMParser === 'undefined') {
    ;(globalThis as unknown as { DOMParser: unknown }).DOMParser = XmlDomParser
  }
}
