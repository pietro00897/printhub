export interface ParsedMaterial {
  /** Índice (base 0) da ferramenta/filamento no arquivo original, mesmo quando as anteriores foram descartadas por usar 0 g. */
  tool?: number
  grams?: number
  type?: string
  colorHex?: string
}

export interface ParsedSlice {
  hours?: number
  materials: ParsedMaterial[]
  printerModel?: string
  /** Trocas de filamento (multicor). Ausente = o arquivo não permite contar. O peso e o tempo do fatiador já incluem a purga. */
  toolChanges?: number
  warnings: string[]
}

export const toolChangesLabel = (n: number): string => `${n} ${n === 1 ? 'troca' : 'trocas'} de filamento`

export const PURGE_INCLUDED_NOTE = 'O peso e o tempo do arquivo já incluem a purga e a torre.'

/** Aviso em texto quando a impressora do arquivo não bate com nenhuma das cadastradas. */
export const printerNotFoundLabel = (model?: string): string =>
  model ? `O arquivo é para ${model}, que não está nas suas impressoras: confira qual usar.` : 'O arquivo não diz a impressora: confira qual usar.'

export const PARSE_WARNING_LABELS: Record<string, string> = {
  'hours-not-found': 'Não encontrei o tempo de impressão no arquivo: preencha à mão.',
  'grams-not-found': 'Não encontrei o peso do filamento no arquivo: preencha à mão.',
  'grams-estimated-from-length': 'Peso estimado a partir do comprimento (PLA 1,75 mm): confira.',
  'not-sliced': 'Este 3MF não está fatiado. Fatie no agente ou use a estimativa pelo volume.',
  'unsupported-format': 'Formato não suportado. Use .gcode, .3mf ou .gx.',
  'corrupt-file': 'Não consegui abrir o arquivo.',
}
