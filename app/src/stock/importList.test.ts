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

// ---------- frases livres em pt-BR (IA4 / IA6) ----------
// Heurísticas: preço é POR CARRETEL; total ("paguei 267 nos 3") vira preço/qtd e fica incerto;
// campo duvidoso entra em `uncertain` e a linha nunca é "pronta com palpite".
type OkLine = Extract<ParsedStockLine, { ok: true }>
const one = (txt: string, hints?: Parameters<typeof parseStockList>[1]) => {
  const r = parseStockList(txt, hints)
  expect(r.lines).toHaveLength(1)
  expect(r.lines[0].ok).toBe(true)
  return r.lines[0] as OkLine
}

test('IA6: "comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89" não vira 1 x 1.000 g', () => {
  const l = one('comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89')
  expect(l).toMatchObject({ quantity: 3, type: 'PETG', colorName: 'Preto', netG: 1000, brand: 'Voolt', priceCents: 8900 })
  expect(l.uncertain).toBeUndefined()
})

test('"2 rolos PLA silk dourado 3D Lab 119": tipo PLA Silk (casa com findFilamentMatch) e cor Dourado', () => {
  const l = one('2 rolos PLA silk dourado 3D Lab 119')
  expect(l).toMatchObject({ quantity: 2, type: 'PLA Silk', colorName: 'Dourado', brand: '3D Lab', priceCents: 11900 })
  expect(l.uncertain).toBeUndefined()
})

test('"PETG azul 1kg x4 R$ 95 cada"', () => {
  const l = one('PETG azul 1kg x4 R$ 95 cada')
  expect(l).toMatchObject({ quantity: 4, type: 'PETG', colorName: 'Azul', netG: 1000, priceCents: 9500 })
  expect(l.brand).toBeUndefined()
  expect(l.uncertain).toBeUndefined()
})

test('duas compras na mesma linha, separadas por " e "', () => {
  const r = parseStockList('3 PETG preto Voolt 89 e 2 PLA branco Voolt 79')
  expect(r.lines).toHaveLength(2)
  expect(r.lines[0]).toMatchObject({ ok: true, lineNo: 1, raw: '3 PETG preto Voolt 89', quantity: 3, type: 'PETG', colorName: 'Preto', brand: 'Voolt', priceCents: 8900 })
  expect(r.lines[1]).toMatchObject({ ok: true, lineNo: 1, raw: '2 PLA branco Voolt 79', quantity: 2, type: 'PLA', colorName: 'Branco', brand: 'Voolt', priceCents: 7900 })
})

test('"e" dentro de uma compra (cor composta) não separa', () => {
  expect(parseStockList('PLA azul e branco Voolt 79').lines).toHaveLength(1)
})

test('uma compra por linha em mensagem com várias linhas', () => {
  const r = parseStockList('comprei 2 rolos de PLA branco 79\n\ncomprei 1 carretel de ABS preto 90')
  expect(r.lines.map((l) => l.lineNo)).toEqual([1, 3])
  expect(r.lines).toMatchObject([{ quantity: 2, type: 'PLA', priceCents: 7900 }, { quantity: 1, type: 'ABS', priceCents: 9000 }])
})

test('quantidade por extenso, "x4" e "4x"', () => {
  expect(one('comprei dois carretéis de PETG preto 1kg 89')).toMatchObject({ quantity: 2, netG: 1000, priceCents: 8900 })
  expect(one('três rolos PLA branco 1kg 79')).toMatchObject({ quantity: 3 })
  expect(one('tres rolos PLA branco 1kg 79')).toMatchObject({ quantity: 3 })
  expect(one('uma bobina de ASA cinza 1kg 100')).toMatchObject({ quantity: 1 })
  expect(one('dez un PETG preto 1kg 80')).toMatchObject({ quantity: 10 })
  expect(one('PETG preto 1kg x4 89').quantity).toBe(4)
  expect(one('PETG preto 1kg 4x 89').quantity).toBe(4)
  expect(one('4x PETG preto 1kg 89').quantity).toBe(4)
})

test('pesos: 0,5 kg, 500 g, 1kg e 1.000 g', () => {
  expect(one('PLA branco 0,5 kg Voolt 49').netG).toBe(500)
  expect(one('PLA branco 500 g Voolt 49').netG).toBe(500)
  expect(one('PLA branco 1kg Voolt 49').netG).toBe(1000)
  expect(one('PLA branco 1.000 g Voolt 49').netG).toBe(1000)
})

test('preço com centavos e marcadores ("por", "a R$ ... cada")', () => {
  expect(one('2 rolos PETG preto 1kg por R$ 89,90').priceCents).toBe(8990)
  expect(one('2 rolos PETG preto 1kg 89,90 cada').priceCents).toBe(8990)
  expect(one('2 rolos PETG preto 1kg a R$ 89 cada').priceCents).toBe(8900)
  expect(one('2 rolos PETG preto 1kg por 89')).toMatchObject({ priceCents: 8900 })
})

test('palavras de ligação não viram marca nem cor', () => {
  const l = one('comprei 3 carretéis de PETG preto 1 kg por R$ 89')
  expect(l.brand).toBeUndefined()
  expect(l.colorName).toBe('Preto')
})

test('marca, tipo e cor vêm das dicas dos filamentos cadastrados', () => {
  const hints = { brands: ['Voolt Premium'], types: ['PLA Carbon'], colorNames: ['Azul Petróleo'] }
  const l = one('comprei 2 carretéis de PLA Carbon azul petroleo da Voolt Premium 1kg por R$ 120', hints)
  expect(l).toMatchObject({ quantity: 2, type: 'PLA Carbon', colorName: 'Azul Petróleo', brand: 'Voolt Premium', netG: 1000, priceCents: 12000 })
  expect(l.uncertain).toBeUndefined()
})

test('preço total: divide pela quantidade e marca o preço como incerto', () => {
  // a divisão depende da quantidade: preço e quantidade ficam para conferir (QA do IA4)
  for (const txt of ['paguei 267 nos 3 carretéis de PETG preto 1kg Voolt', '3 carretéis PETG preto 1kg Voolt total 267', 'PETG preto 1kg Voolt por R$ 267 os 3']) {
    const l = one(txt)
    expect(l).toMatchObject({ quantity: 3, priceCents: 8900 })
    expect([...(l.uncertain ?? [])].sort()).toEqual(['priceCents', 'quantity'])
  }
})

test('segurança: número sem unidade que pode ser peso ou preço fica incerto', () => {
  const l = one('PETG preto Voolt 1000')
  expect(l.uncertain).toEqual(expect.arrayContaining(['netG', 'priceCents']))
  expect(one('PETG preto Voolt 89').uncertain).toBeUndefined() // 89 não é peso plausível: preço
})

test('segurança: dois números candidatos a preço ficam incertos', () => {
  expect(one('PETG preto Voolt 89 95').uncertain).toContain('priceCents')
})

test('segurança: fala em carretéis mas a quantidade não foi achada', () => {
  const l = one('comprei carretéis de PETG preto 1kg Voolt por R$ 89')
  expect(l.uncertain).toEqual(['quantity'])
  expect(l).toMatchObject({ netG: 1000, priceCents: 8900 })
})

test('segurança: duas quantidades diferentes ficam incertas', () => {
  expect(one('3 PETG preto 1kg Voolt x4 89').uncertain).toContain('quantity')
})

test('lista simples sem palavra de unidade mantém o comportamento (1o número = qtd) e fica certa', () => {
  const l = one('3 PETG preto 1kg Voolt 89')
  expect(l).toMatchObject({ quantity: 3, netG: 1000, priceCents: 8900 })
  expect(l.uncertain).toBeUndefined()
})

test('frase sem sentido (sem tipo) não é entendida', () => {
  expect(parseStockList('comprei umas coisas por 50 reais').lines[0]).toEqual({ ok: false, lineNo: 1, raw: 'comprei umas coisas por 50 reais' })
})

// ---------- QA do IA4: frases que erravam em silêncio ----------
const QA_HINTS = { brands: ['Voolt', '3D Lab', '3D Fila'], types: [], colorNames: [] }

test('QA B1: duas cores na mesma compra não perdem uma cor e ficam para conferir', () => {
  const l = one('1 PLA preto e branco Voolt 79', QA_HINTS)
  expect(l.colorName).toBe('Preto e Branco')
  expect(l.uncertain).toContain('quantity')
  expect(l).toMatchObject({ brand: 'Voolt', priceCents: 7900 })
})

test('QA B1: compras separadas por vírgula viram linhas separadas', () => {
  const r = oks(parseStockList('2x PLA preto, 1x PLA branco, Voolt, 79', QA_HINTS).lines)
  expect(r).toHaveLength(2)
  expect(r[0]).toMatchObject({ type: 'PLA', colorName: 'Preto', quantity: 2 })
  expect(r[1]).toMatchObject({ type: 'PLA', colorName: 'Branco', quantity: 1, brand: 'Voolt', priceCents: 7900 })
})

test('QA B1: vírgula decimal não separa compras', () => {
  expect(oks(parseStockList('PLA preto 1,5 kg Voolt 129,90', QA_HINTS).lines)).toHaveLength(1)
})

test('QA B2: "preço x quantidade" no fim não inverte quantidade e preço', () => {
  const l = one('PETG preto 1kg Voolt 89 x 3', QA_HINTS)
  expect(l).toMatchObject({ quantity: 3, priceCents: 8900, netG: 1000 })
})

test('QA B2: quantidade acima de 50 nunca sai certa', () => {
  expect(one('89x PETG preto 1kg Voolt 3', QA_HINTS).uncertain).toContain('quantity')
})

test('QA B2: par "N x M" com dois números pequenos fica todo em dúvida', () => {
  const l = one('PETG preto 1kg Voolt 3 x 20', QA_HINTS)
  expect(l.uncertain).toEqual(expect.arrayContaining(['quantity', 'priceCents']))
})

test('QA B3: "paguei 267 em 3" lê 3 carretéis e divide o preço, com dúvida', () => {
  for (const txt of ['paguei 267 em 3 PETG preto', 'paguei 267 por 3 PETG preto']) {
    const l = one(txt, QA_HINTS)
    expect(l).toMatchObject({ quantity: 3, priceCents: 8900 })
    expect(l.uncertain).toEqual(expect.arrayContaining(['priceCents', 'quantity']))
  }
})

test('QA B4: "reais" não vira marca', () => {
  const l = one('2 PLA branco 1kg 79 reais cada')
  expect(l.brand).toBeUndefined()
  expect(l).toMatchObject({ quantity: 2, priceCents: 7900 })
})

test('QA: palavra desconhecida antes da quantidade deixa a quantidade em dúvida', () => {
  const l = one('compre 3 PETG preto 1kg Voolt 89', QA_HINTS)
  expect(l).toMatchObject({ quantity: 3, priceCents: 8900 })
  expect(l.uncertain).toContain('quantity')
})

test('QA: peso no começo sem quantidade ("2 kg de PLA") deixa a quantidade em dúvida', () => {
  const l = one('2 kg de PLA preto Voolt 150', QA_HINTS)
  expect(l).toMatchObject({ netG: 2000, priceCents: 15000 })
  expect(l.uncertain).toContain('quantity')
})

test('QA: os casos que já davam certo continuam certos', () => {
  expect(one('comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89', QA_HINTS)).toMatchObject({ quantity: 3, netG: 1000, priceCents: 8900 })
  expect(one('comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89', QA_HINTS).uncertain).toBeUndefined()
  expect(one('3x PETG preto 1kg 89').uncertain).toBeUndefined()
  expect(one('PETG azul 1kg x4 R$ 95 cada')).toMatchObject({ quantity: 4, priceCents: 9500 })
})

// ---------- IA8: parênteses e listas com vírgula ----------

test('quantidade entre parênteses: "(3)" é quantidade em dúvida, não preço', () => {
  const [l] = oks(parseStockList('PLA preto 1 kg Voolt 79 (3)').lines)
  expect(l).toMatchObject({ quantity: 3, brand: 'Voolt', netG: 1000, priceCents: 7900, uncertain: ['quantity'] })
})

test('quantidade entre parênteses com unidade sai certa', () => {
  const [l] = oks(parseStockList('PETG branco 1kg Voolt 89 (2 rolos)').lines)
  expect(l).toMatchObject({ quantity: 2, priceCents: 8900 })
  expect(l.uncertain).toBeUndefined()
})

test('marca e preço no fim valem para as outras compras da linha, com o preço em dúvida', () => {
  const ls = oks(parseStockList('2x PLA preto, 1x PLA branco, Voolt, 79').lines)
  expect(ls).toHaveLength(2)
  expect(ls[0]).toMatchObject({ quantity: 2, colorName: 'Preto', brand: 'Voolt', priceCents: 7900, uncertain: ['priceCents'] })
  expect(ls[1]).toMatchObject({ quantity: 1, colorName: 'Branco', brand: 'Voolt', priceCents: 7900, uncertain: ['priceCents'] })
})

test('compras com marca e preço próprios não herdam nada', () => {
  const ls = oks(parseStockList('PLA preto Voolt 79 e PETG branco 3D Fila 99').lines)
  expect(ls[0]).toMatchObject({ brand: 'Voolt', priceCents: 7900 })
  expect(ls[0].uncertain).toBeUndefined()
  expect(ls[1]).toMatchObject({ brand: '3D Fila', priceCents: 9900 })
})

test('diâmetro do filamento não vira marca nem preço', () => {
  for (const line of ['PLA preto 1,75mm 1kg Voolt R$ 89,90', 'PLA preto 1.75 mm 1kg Voolt R$ 89,90']) {
    const out = parseStockList(line)
    const l = out.lines[0]
    if (!l.ok) throw new Error('linha não lida')
    expect(l.brand).toBe('Voolt')
    expect(l.priceCents).toBe(8990)
  }
})
