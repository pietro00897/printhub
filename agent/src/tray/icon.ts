/** Gera um .ico 16x16 (32 bpp) simples: disco azul com um quadrado claro no centro. */
export function makeIcoBase64(): string {
  const size = 16
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // BMP guarda as linhas de baixo para cima
      const o = ((size - 1 - y) * size + x) * 4
      const dx = x - 7.5
      const dy = y - 7.5
      if (dx * dx + dy * dy > 7.5 * 7.5) continue // transparente
      const inner = Math.abs(dx) < 3 && Math.abs(dy) < 3
      const [r, g, b] = inner ? [255, 255, 255] : [37, 99, 235]
      pixels[o] = b
      pixels[o + 1] = g
      pixels[o + 2] = r
      pixels[o + 3] = 255
    }
  }
  const mask = Buffer.alloc(size * 4) // máscara AND toda zerada: o alfa manda
  const dib = Buffer.alloc(40)
  dib.writeUInt32LE(40, 0)
  dib.writeInt32LE(size, 4)
  dib.writeInt32LE(size * 2, 8) // altura dobrada (XOR + AND)
  dib.writeUInt16LE(1, 12)
  dib.writeUInt16LE(32, 14)
  dib.writeUInt32LE(pixels.length + mask.length, 20)
  const data = Buffer.concat([dib, pixels, mask])

  const header = Buffer.alloc(22)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2) // tipo: ícone
  header.writeUInt16LE(1, 4) // 1 imagem
  header[6] = size
  header[7] = size
  header.writeUInt16LE(1, 10) // planos
  header.writeUInt16LE(32, 12)
  header.writeUInt32LE(data.length, 14)
  header.writeUInt32LE(22, 18)
  return Buffer.concat([header, data]).toString('base64')
}
