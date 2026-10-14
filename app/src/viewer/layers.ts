import type { ToolpathLayer } from './toolpath'

// upTo é o índice 0-based da camada; fora da faixa é limitado.
export function layerRange(
  layers: ToolpathLayer[],
  upTo: number,
  onlyThis: boolean,
): { start: number; count: number } {
  if (layers.length === 0) return { start: 0, count: 0 }
  const i = Math.min(Math.max(Math.trunc(upTo), 0), layers.length - 1)
  const last = layers[i]
  if (onlyThis) return { start: last.start, count: last.count }
  return { start: 0, count: last.start + last.count }
}
