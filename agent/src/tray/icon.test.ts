import { describe, expect, it } from 'vitest'
import { ICON_SIZES, STATE_COLORS, makeIco, makeIcoBase64, type IconKind } from './icon'

const kinds: IconKind[] = ['idle', 'working', 'paused', 'offline']

/** Lê o pixel (x, y) (origem no topo) da imagem de tamanho `size`: [r, g, b, a]. */
function pixel(ico: Buffer, size: number, x: number, y: number): number[] {
  const idx = ICON_SIZES.indexOf(size as (typeof ICON_SIZES)[number])
  const offset = ico.readUInt32LE(6 + idx * 16 + 12)
  const o = offset + 40 + ((size - 1 - y) * size + x) * 4
  return [ico[o + 2], ico[o + 1], ico[o], ico[o + 3]]
}

describe('makeIco', () => {
  const ico = makeIco('idle')

  it('tem cabeçalho válido com 5 imagens 32 bpp', () => {
    expect(ico.readUInt16LE(0)).toBe(0)
    expect(ico.readUInt16LE(2)).toBe(1)
    expect(ico.readUInt16LE(4)).toBe(5)
    ICON_SIZES.forEach((s, i) => {
      const e = 6 + i * 16
      expect(ico[e]).toBe(s)
      expect(ico[e + 1]).toBe(s)
      expect(ico.readUInt16LE(e + 6)).toBe(32)
      const size = ico.readUInt32LE(e + 8)
      const offset = ico.readUInt32LE(e + 12)
      expect(offset + size).toBeLessThanOrEqual(ico.length)
      expect(ico.readUInt32LE(offset)).toBe(40)
      expect(ico.readInt32LE(offset + 4)).toBe(s)
      expect(ico.readInt32LE(offset + 8)).toBe(s * 2)
    })
    const last = 6 + 4 * 16
    expect(ico.readUInt32LE(last + 12) + ico.readUInt32LE(last + 8)).toBe(ico.length)
  })

  it('o canto é transparente em todos os tamanhos', () => {
    for (const s of ICON_SIZES) expect(pixel(ico, s, 0, 0)[3]).toBe(0)
  })

  it('o ponto de estado tem a cor certa', () => {
    for (const k of kinds) {
      const p = pixel(makeIco(k), 48, Math.round(48 * 0.74), Math.round(48 * 0.74))
      expect(p.slice(0, 3)).toEqual([...STATE_COLORS[k]])
      expect(p[3]).toBe(255)
    }
  })

  it('estados diferentes dão ícones diferentes', () => {
    expect(new Set(kinds.map((k) => makeIcoBase64(k))).size).toBe(4)
  })

  it('usa cache por estado', () => {
    expect(makeIcoBase64('working')).toBe(makeIcoBase64('working'))
  })
})
