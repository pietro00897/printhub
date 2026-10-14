export interface Box {
  x1: number
  y1: number
  x2: number
  y2: number
}

export interface Detection {
  conf: number
  box: Box
}

export interface PostprocessOptions {
  confThresh?: number
  iou?: number
}

function iouOf(a: Box, b: Box): number {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1)
  if (w <= 0 || h <= 0) return 0
  const inter = w * h
  const union = (a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - inter
  return union > 0 ? inter / union : 0
}

/**
 * `boxes` é [N·4] (x1, y1, x2, y2 normalizados) e `confs` é [N]. Descarta conf < limiar e aplica NMS.
 */
export function postprocess(
  boxes: ArrayLike<number>,
  confs: ArrayLike<number>,
  { confThresh = 0.08, iou = 0.45 }: PostprocessOptions = {},
): Detection[] {
  const cands: Detection[] = []
  for (let i = 0; i < confs.length; i++) {
    const conf = confs[i]!
    if (!(conf >= confThresh)) continue
    cands.push({ conf, box: { x1: boxes[i * 4]!, y1: boxes[i * 4 + 1]!, x2: boxes[i * 4 + 2]!, y2: boxes[i * 4 + 3]! } })
  }
  cands.sort((a, b) => b.conf - a.conf)
  const kept: Detection[] = []
  for (const c of cands) {
    if (kept.every((k) => iouOf(k.box, c.box) <= iou)) kept.push(c)
  }
  return kept
}
