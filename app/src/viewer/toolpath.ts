export interface ToolpathLayer { z: number; start: number; count: number } // em segmentos
export interface Toolpath {
  positions: Float32Array // 6 floats por segmento: x1 y1 z1 x2 y2 z2
  layers: ToolpathLayer[]
  segmentCount: number
  sampled: boolean
  sampleEvery: number // 1 = todos os segmentos
  bounds: { min: [number, number, number]; max: [number, number, number] } | null
}

type Emit = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => void

// Percorre as linhas sem split (arquivos de 100+ MB) e chama emit a cada segmento de extrusão.
function scan(text: string, emit: Emit): void {
  let x = 0, y = 0, z = 0, e = 0
  let absXYZ = true
  let absE = true
  const len = text.length
  let pos = 0
  while (pos < len) {
    let end = text.indexOf('\n', pos)
    if (end === -1) end = len
    const lineStart = pos
    // ';' só dentro da linha (indexOf global viraria O(n²) sem comentários)
    let stop = lineStart
    while (stop < end && text.charCodeAt(stop) !== 59) stop++
    pos = end + 1

    // primeira palavra
    let i = lineStart
    while (i < stop && text.charCodeAt(i) <= 32) i++
    if (i >= stop) continue
    const c0 = text.charCodeAt(i) | 32
    let cmd = ''
    if (c0 === 103 || c0 === 109) { // g | m
      let j = i + 1
      while (j < stop && text.charCodeAt(j) > 32) j++
      cmd = text.slice(i, j).toLowerCase()
      i = j
    } else continue

    if (cmd === 'g90') { absXYZ = true; absE = true; continue }
    if (cmd === 'g91') { absXYZ = false; absE = false; continue }
    if (cmd === 'm82') { absE = true; continue }
    if (cmd === 'm83') { absE = false; continue }
    const isMove = cmd === 'g0' || cmd === 'g00' || cmd === 'g1' || cmd === 'g01' ||
      cmd === 'g2' || cmd === 'g02' || cmd === 'g3' || cmd === 'g03'
    const isSet = cmd === 'g92'
    if (!isMove && !isSet) continue

    let nx = NaN, ny = NaN, nz = NaN, ne = NaN
    while (i < stop) {
      const ch = text.charCodeAt(i) | 32
      if (text.charCodeAt(i) <= 32) { i++; continue }
      let j = i + 1
      while (j < stop && text.charCodeAt(j) > 32) j++
      if (ch === 120 || ch === 121 || ch === 122 || ch === 101) { // x y z e
        const v = parseFloat(text.slice(i + 1, j))
        if (ch === 120) nx = v
        else if (ch === 121) ny = v
        else if (ch === 122) nz = v
        else ne = v
      }
      i = j
    }

    if (isSet) {
      if (!Number.isNaN(nx)) x = nx
      if (!Number.isNaN(ny)) y = ny
      if (!Number.isNaN(nz)) z = nz
      if (!Number.isNaN(ne)) e = ne
      continue
    }

    const x2 = Number.isNaN(nx) ? x : absXYZ ? nx : x + nx
    const y2 = Number.isNaN(ny) ? y : absXYZ ? ny : y + ny
    const z2 = Number.isNaN(nz) ? z : absXYZ ? nz : z + nz
    let de = 0
    if (!Number.isNaN(ne)) {
      const e2 = absE ? ne : e + ne
      de = e2 - e
      e = e2
    }
    if (de > 0 && (x2 !== x || y2 !== y)) emit(x, y, z, x2, y2, z2)
    x = x2; y = y2; z = z2
  }
}

export function parseToolpath(text: string, maxSegments = 2_000_000): Toolpath {
  let total = 0
  scan(text, () => { total++ })
  if (total === 0) {
    return { positions: new Float32Array(0), layers: [], segmentCount: 0, sampled: false, sampleEvery: 1, bounds: null }
  }

  const k = total > maxSegments ? Math.ceil(total / maxSegments) : 1
  const kept = Math.ceil(total / k)
  const positions = new Float32Array(kept * 6)
  const layers: ToolpathLayer[] = []
  let min: [number, number, number] = [Infinity, Infinity, Infinity]
  let max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  let idx = 0
  let n = 0
  scan(text, (x1, y1, z1, x2, y2, z2) => {
    if (n++ % k !== 0) return
    const o = idx * 6
    positions[o] = x1; positions[o + 1] = y1; positions[o + 2] = z1
    positions[o + 3] = x2; positions[o + 4] = y2; positions[o + 5] = z2
    const cur = layers[layers.length - 1]
    if (!cur || Math.abs(z2 - cur.z) > 1e-4) layers.push({ z: z2, start: idx, count: 1 })
    else cur.count++
    if (x1 < min[0]) min[0] = x1
    if (x2 < min[0]) min[0] = x2
    if (y1 < min[1]) min[1] = y1
    if (y2 < min[1]) min[1] = y2
    if (z1 < min[2]) min[2] = z1
    if (z2 < min[2]) min[2] = z2
    if (x1 > max[0]) max[0] = x1
    if (x2 > max[0]) max[0] = x2
    if (y1 > max[1]) max[1] = y1
    if (y2 > max[1]) max[1] = y2
    if (z1 > max[2]) max[2] = z1
    if (z2 > max[2]) max[2] = z2
    idx++
  })
  min = [min[0], min[1], min[2]]
  max = [max[0], max[1], max[2]]
  return { positions, layers, segmentCount: idx, sampled: k > 1, sampleEvery: k, bounds: { min, max } }
}
