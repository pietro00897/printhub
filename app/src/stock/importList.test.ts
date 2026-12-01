import { expect, test } from 'vitest'
import { parseBrNumber, parseStockList, type ParsedStockLine } from './importList'

const oks = (lines: ParsedStockLine[]) => lines.filter((l): l is Extract<ParsedStockLine, { ok: true }> => l.ok)

test('números BR', () => {
  expect(parseBrNumber('1.000')).toBe(1000)
  expect(parseBrNumber('89,90')).toBe(89.9)
  expect(parseBrNumber('R$ 1.234,50')).toBe(1234.5)
  expect(parseBrNumber('1,5')).toBe(1.5)
  expect(parseBrNumber('abc')).toBeNull()
})

test('vazio', () => {
  expect(parseStockList('  \n\n')).toMatchObject({ format: 'empty', header: null, lines: [] })
})

test('lista simples: quantidade, tipo, cor, peso, marca e preço', () => {
  const r = parseStockList('3 PETG preto 1kg Voolt 89')
  expect(r.format).toBe('list')
  expect(r.header).toBeNull()
  expect(r.lines[0]).toMatchObject({
    ok: true, lineNo: 1, quantity: 3, type: 'PETG', colorName: 'Preto', colorEstimated: true,
    netG: 1000, brand: 'Voolt', priceCents: 8900,
  })
  expect((r.lines[0] as { colorHex?: string }).colorHex).toMatch(/^#[0-9a-f]{6}$/)
})

test('PLA+ com marca de 3D Lab e R$ com vírgula', () => {
  const [l] = oks(parseStockList('PLA+ branco 3D Lab 1kg R$ 79,90').lines)
  expect(l).toMatchObject({ type: 'PLA+', quantity: 1, netG: 1000, brand: '3D Lab', priceCents: 7990, colorName: 'Branco' })
})

test('2x PLA silk dourado, sem peso nem preço', () => {
  const [l] = oks(parseStockList('2x PLA silk dourado').lines)
  expect(l).toMatchObject({ quantity: 2, type: 'PLA Silk', colorName: 'Dourado' })
  expect(l.netG).toBeUndefined()
  expect(l.priceCents).toBeUndefined()
  expect(l.brand).toBeUndefined()
})

test('pesos variados e quantidade com palavra', () => {
  const lines = oks(parseStockList(['1,5kg PLA azul claro Voolt', '500 g ABS cinza', '1000g TPU', '2 rolos PETG vermelho', '4 carretéis ASA preto'].join('\n')).lines)
  expect(lines[0]).toMatchObject({ netG: 1500, quantity: 1, type: 'PLA', colorName: 'Azul claro', brand: 'Voolt' })
  expect(lines[1]).toMatchObject({ netG: 500, type: 'ABS', colorName: 'Cinza' })
  expect(lines[2]).toMatchObject({ netG: 1000, type: 'TPU' })
  expect(lines[3]).toMatchObject({ quantity: 2, type: 'PETG' })
  expect(lines[4]).toMatchObject({ quantity: 4, type: 'ASA' })
})

test('preço com milhar e dicas de marca, tipo e cor', () => {
  const hints = { brands: ['Voolt Premium'], types: ['PLA Carbon'], colorNames: ['Azul Petróleo'] }
  const [l] = oks(parseStockList('PLA Carbon azul petroleo voolt premium 1kg 1.250,00', hints).lines)
  expect(l).toMatchObject({ type: 'PLA Carbon', colorName: 'Azul Petróleo', brand: 'Voolt Premium', priceCents: 125000, netG: 1000 })
})

test('linha não entendida', () => {
  const r = parseStockList('3 PETG preto 1kg Voolt 89\nblablabla\n\n')
  expect(r.lines).toHaveLength(2)
  expect(r.lines[1]).toEqual({ ok: false, lineNo: 2, raw: 'blablabla' })
})

test('tabela com ponto e vírgula e cabeçalho', () => {
  const txt = 'Marca;Tipo;Cor;Peso (g);Preço;Qtd\nVoolt;PETG;Preto;1000;89,90;3\n3D Lab;PLA Silk;Dourado;1kg;R$ 120;2\n'
  const r = parseStockList(txt)
  expect(r.format).toBe('table')
  expect(r.header).toBe('detected')
  expect(r.columns).toEqual(['brand', 'type', 'color', 'weight', 'price', 'qty'])
  expect(r.lines).toHaveLength(2)
  expect(r.lines[0]).toMatchObject({ ok: true, lineNo: 2, brand: 'Voolt', type: 'PETG', colorName: 'Preto', netG: 1000, priceCents: 8990, quantity: 3 })
  expect(r.lines[1]).toMatchObject({ lineNo: 3, brand: '3D Lab', type: 'PLA Silk', netG: 1000, priceCents: 12000, quantity: 2 })
})

test('tabela com tabulação, cabeçalho com acento e coluna hex', () => {
  const txt = 'Marca\tMaterial\tCor\tCor Hex\tPeso\tValor\tQuantidade\nVoolt\tpetg\tVerde\t#00ff00\t1\t80\t1'
  const r = parseStockList(txt)
  expect(r.header).toBe('detected')
  expect(r.lines[0]).toMatchObject({ ok: true, type: 'PETG', colorName: 'Verde', colorHex: '#00ff00', netG: 1000, priceCents: 8000 })
  expect((r.lines[0] as { colorEstimated?: boolean }).colorEstimated).toBeFalsy()
})

test('tabela sem cabeçalho: ordem Marca;Tipo;Cor;Peso;Preço;Qtd', () => {
  const r = parseStockList('Voolt;PETG;Preto;1000;89;3\nVoolt;PLA;Branco')
  expect(r.header).toBe('assumed')
  expect(r.columns).toEqual(['brand', 'type', 'color', 'weight', 'price', 'qty'])
  expect(r.lines[0]).toMatchObject({ ok: true, quantity: 3, netG: 1000, priceCents: 8900, colorEstimated: true })
  expect(r.lines[1]).toMatchObject({ ok: true, type: 'PLA', quantity: 1 })
})

test('tabela: linha sem tipo não é entendida', () => {
  const r = parseStockList('Marca;Tipo;Cor\nVoolt;;Preto')
  expect(r.lines[0]).toEqual({ ok: false, lineNo: 2, raw: 'Voolt;;Preto' })
})

test('100 linhas sem perder nenhuma (lista e tabela)', () => {
  const list = Array.from({ length: 100 }, (_, i) => (i % 10 === 9 ? 'xyz' : `${(i % 5) + 1} PETG preto 1kg Voolt ${80 + i}`)).join('\n')
  const a = parseStockList(list)
  expect(a.lines).toHaveLength(100)
  expect(a.lines.filter((l) => !l.ok)).toHaveLength(10)
  expect(a.lines.map((l) => l.lineNo)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1))
  const table = Array.from({ length: 100 }, (_, i) => `Voolt\tPLA\tCor ${i}\t1000\t${80 + i}\t1`).join('\r\n')
  const b = parseStockList(table)
  expect(b.format).toBe('table')
  expect(b.lines).toHaveLength(100)
  expect(b.lines.every((l) => l.ok)).toBe(true)
})
