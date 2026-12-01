import type { PrintHistory } from '../domain/types'

export const isPartial = (h: PrintHistory): boolean => h.result !== 'completed'

/** Percentual inteiro para baixo; 0 vira "início" (quem chama escolhe a frase). */
export const progressPercent = (progress: number | null): number => Math.floor((progress ?? 0) * 100)

/** "em 43%" ou "no início". */
export const atProgress = (progress: number | null): string => {
  const p = progressPercent(progress)
  return p <= 0 ? 'no início' : `em ${p}%`
}

export const totalGrams = (h: PrintHistory): number => (h.grams ?? []).reduce((sum, g) => sum + g.grams, 0)

/** Gramas no aviso: arredondadas, no mínimo 1 quando há consumo. */
export const noticeGrams = (grams: number): number => (grams > 0 ? Math.max(1, Math.round(grams)) : 0)

export function noticeText(h: PrintHistory, printerName: string): string {
  const g = noticeGrams(totalGrams(h))
  if (!isPartial(h)) return `${printerName} terminou ${h.fileName} — descontar ${g > 0 ? `${g} g ` : ''}do estoque?`
  const verb = h.result === 'error' ? `interrompida ${atProgress(h.progress)} (queda ou erro)` : `cancelada ${atProgress(h.progress)}`
  return `${printerName}: ${h.fileName} ${verb} — descontar ${g > 0 ? `~${g} g ` : ''}do estoque${g > 0 ? ' (estimativa)' : ''}?`
}

export function chipLabel(h: PrintHistory): string | null {
  return h.result === 'cancelled' ? 'Cancelada' : h.result === 'error' ? 'Interrompida' : null
}

export function subtitleText(h: PrintHistory, partName: string | null): string | null {
  if (!isPartial(h)) return null
  const head = `${h.result === 'error' ? 'Interrompida' : 'Cancelada'} ${atProgress(h.progress)}`
  return partName ? `${head} · Peça ${partName}, que continua como está (não vira impressa).` : `${head}. As gramas são uma estimativa pelo progresso.`
}

export function consumeNote(h: PrintHistory, partName: string | null): string {
  if (!isPartial(h)) return `Impressão: ${h.fileName}`
  const kind = h.result === 'error' ? 'interrompida' : 'cancelada'
  return `Impressão ${kind} (${progressPercent(h.progress)}%): ${partName ? `${partName} — ` : ''}${h.fileName}`
}

export function estimateNote(h: PrintHistory, estimateG: number | null): string {
  return estimateG === null
    ? 'Sem estimativa: informe as gramas gastas.'
    : `Estimativa: ~${noticeGrams(estimateG)} g pelo progresso de ${progressPercent(h.progress)}%. Corrija se souber o valor.`
}

/** Filamento pré-escolhido por ferramenta a partir dos materiais da peça; '' = escolher. */
export function prefillFilaments(materialIds: string[], tools: number): string[] {
  if (materialIds.length === tools) return materialIds
  return Array.from({ length: tools }, () => '')
}
