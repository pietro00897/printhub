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
  warnings: string[]
}

export const PARSE_WARNING_LABELS: Record<string, string> = {
  'hours-not-found': 'Não encontrei o tempo de impressão no arquivo: preencha à mão.',
  'grams-not-found': 'Não encontrei o peso do filamento no arquivo: preencha à mão.',
  'grams-estimated-from-length': 'Peso estimado a partir do comprimento (PLA 1,75 mm): confira.',
  'not-sliced': 'Este 3MF não está fatiado. Fatie antes ou preencha à mão.',
  'unsupported-format': 'Formato não suportado. Use .gcode, .3mf ou .gx.',
  'corrupt-file': 'Não consegui abrir o arquivo.',
}
