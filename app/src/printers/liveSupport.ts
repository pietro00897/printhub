/**
 * O agente acompanha ao vivo impressoras Klipper/Moonraker e Flashforge (agent/src/printers).
 * Para marcas que ele ainda não fala, a tela não manda "instalar o agente": diz que o acompanhamento
 * ao vivo não existe para elas, mas que orçar funciona normalmente. Sem campo de modelo no cadastro,
 * a marca vem do nome que a pessoa deu.
 */
const UNSUPPORTED: { brand: string; match: RegExp }[] = [
  { brand: 'Bambu Lab', match: /bambu/i },
]

/** Marca sem acompanhamento ao vivo pelo agente, ou null. */
export function liveUnsupportedBrand(printerName: string): string | null {
  return UNSUPPORTED.find((u) => u.match.test(printerName))?.brand ?? null
}

export const liveUnsupportedText = (brand: string) =>
  `O acompanhamento ao vivo ainda não existe para ${brand}. Ela serve normalmente para orçar.`

export const NO_AGENT_TEXT = 'Serve normalmente para orçar. Para ver o estado ao vivo, instale o agente no PC (veja em Config).'
