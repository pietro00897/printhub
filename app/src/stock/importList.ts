import { normalizeType } from '../filaments/match'

// Leitor puro de planilha/lista de compras de filamento. Não toca em banco nem em tela.

export type StockColumn = 'brand' | 'type' | 'color' | 'hex' | 'weight' | 'price' | 'qty' | 'ignore'

export interface ParsedStockHints {
  brands: string[]
  types: string[]
  colorNames: string[]
}

export type ParsedStockLine =
  | { ok: false; lineNo: number; raw: string }
  | {
      ok: true
      lineNo: number
      raw: string
      brand?: string
      type: string
      colorName?: string
      colorHex?: string
      colorEstimated?: boolean
      quantity: number
      netG?: number
      priceCents?: number
      /** Campos em que o leitor não teve certeza; a linha não pode sair pronta com palpite. */
      uncertain?: UncertainField[]
    }

export interface ParsedStockList {
  format: 'table' | 'list' | 'empty'
  header: 'detected' | 'assumed' | null
  columns: StockColumn[]
  lines: ParsedStockLine[]
}

const DEFAULT_COLUMNS: StockColumn[] = ['brand', 'type', 'color', 'weight', 'price', 'qty']

// ---------- texto ----------

/** Minúsculas sem acento, preservando o tamanho da string (índices valem para o original). */
function fold(s: string): string {
  return s.replace(/[\u0080-￿]/g, (ch) => ch.normalize('NFD')[0]).toLowerCase()
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** Regex de frase (já "dobrada"): espaço e hífen são intercambiáveis; só casa palavra inteira. */
function phraseRe(foldedPhrase: string): RegExp {
  const body = foldedPhrase.trim().split(/[\s-]+/).map(esc).join('[\\s-]*')
  return new RegExp(`(?<![a-z0-9+])${body}(?![a-z0-9+])`)
}

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)
const squash = (s: string) => s.replace(/\s+/g, ' ').trim()

// ---------- números BR ----------

/** "1.000" = 1000; "89,90" = 89,9; "R$ 1.234,50" = 1234,5. */
export function parseBrNumber(input: string): number | null {
  const s = input.replace(/R\$/gi, '').replace(/\s+/g, '')
  if (!/^\d+(?:[.,]\d+)*$/.test(s)) return null
  const dots = (s.match(/\./g) ?? []).length
  const commas = (s.match(/,/g) ?? []).length
  let norm: string
  if (dots && commas) {
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.'
    const thou = dec === ',' ? '.' : ','
    norm = s.split(thou).join('').replace(dec, '.')
  } else if (commas > 1) norm = s.split(',').join('')
  else if (dots > 1) norm = s.split('.').join('')
  else if (commas === 1) norm = s.replace(',', '.')
  else if (dots === 1 && /^[1-9]\d{0,2}\.\d{3}$/.test(s)) norm = s.replace('.', '')
  else norm = s
  const n = Number(norm)
  return Number.isFinite(n) ? n : null
}

const toCents = (n: number) => Math.round(n * 100)

function weightFrom(value: string, unit: string | undefined): number | undefined {
  const n = parseBrNumber(value)
  if (n === null || n <= 0) return undefined
  const kg = unit ? /^k/i.test(unit) : n <= 20
  return Math.round(kg ? n * 1000 : n)
}

// ---------- tipos ----------

const BUILTIN_TYPES = ['PLA+', 'PLA Plus', 'PLA Silk', 'PLA Matte', 'PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PA/Nylon', 'Nylon', 'PA', 'PC', 'HIPS', 'PVA']

function typeCandidates(hints?: ParsedStockHints): string[] {
  const all = [...BUILTIN_TYPES, ...(hints?.types ?? []).map((t) => t.trim()).filter(Boolean)]
  // o mais longo vence; em empate, a lista embutida vem antes
  return all.map((t, i) => ({ t, i, len: normalizeType(t).length })).sort((a, b) => b.len - a.len || a.i - b.i).map((x) => x.t)
}

/** Nome canônico do tipo, se a chave normalizada bate com algum conhecido. */
function canonicalType(raw: string, hints?: ParsedStockHints): string {
  const key = normalizeType(raw)
  return typeCandidates(hints).find((t) => normalizeType(t) === key) ?? raw.trim()
}

// ---------- cores ----------

const COLORS: Array<{ names: string[]; hex: string }> = [
  { names: ['preto', 'preta', 'black'], hex: '#1a1a1a' },
  { names: ['branco', 'branca', 'white'], hex: '#f5f5f5' },
  { names: ['cinza claro', 'cinza clara'], hex: '#bdbdbd' },
  { names: ['cinza escuro', 'cinza escura', 'grafite'], hex: '#4a4a4a' },
  { names: ['cinza', 'gray', 'grey'], hex: '#808080' },
  { names: ['prata', 'prateado', 'prateada', 'silver'], hex: '#c0c0c0' },
  { names: ['vermelho', 'vermelha', 'red'], hex: '#d32f2f' },
  { names: ['vinho', 'bordo'], hex: '#7b1f35' },
  { names: ['azul claro', 'azul clara', 'celeste'], hex: '#64b5f6' },
  { names: ['azul escuro', 'azul escura', 'azul marinho'], hex: '#0d2b6b' },
  { names: ['azul', 'blue'], hex: '#1976d2' },
  { names: ['ciano', 'turquesa'], hex: '#00acc1' },
  { names: ['verde claro', 'verde clara'], hex: '#81c784' },
  { names: ['verde escuro', 'verde escura'], hex: '#1b5e20' },
  { names: ['verde', 'green'], hex: '#388e3c' },
  { names: ['amarelo', 'amarela', 'yellow'], hex: '#fdd835' },
  { names: ['laranja', 'orange'], hex: '#fb8c00' },
  { names: ['roxo', 'roxa', 'lilas', 'violeta', 'purple'], hex: '#7b1fa2' },
  { names: ['rosa', 'pink'], hex: '#f48fb1' },
  { names: ['marrom', 'castanho', 'brown'], hex: '#6d4c41' },
  { names: ['dourado', 'dourada', 'ouro', 'gold'], hex: '#d4af37' },
  { names: ['bege', 'creme'], hex: '#e6d5b8' },
  { names: ['natural'], hex: '#efe6d2' },
  { names: ['transparente', 'translucido', 'translucida', 'cristal'], hex: '#e8f1f5' },
]

const COLOR_BY_NAME = new Map<string, string>(COLORS.flatMap((c) => c.names.map((n) => [n, c.hex] as const)))
const hexByName = (name: string): string | undefined => COLOR_BY_NAME.get(fold(squash(name)))


// ---------- extração em linha de texto livre ----------
//
// Heurísticas (frase livre pt-BR):
// - preço é POR CARRETEL; "total"/"paguei N"/"N nos 3" divide pela quantidade e marca o preço como incerto;
// - quantidade: dígito ou número por extenso antes de rolo/carretel/bobina/un, "x4"/"4x", ou número solto
//   no começo da frase (lista simples: "3 PETG preto 1kg Voolt 89");
// - dúvida (duas quantidades, dois preços, número sem unidade que pode ser peso ou preço, carretéis sem
//   quantidade) vai para `uncertain`: a linha nunca sai "pronta" com palpite;
// - "PLA silk dourado" vira tipo "PLA Silk" + cor "Dourado" (o tipo normalizado casa com o do estoque).

export type UncertainField = 'quantity' | 'netG' | 'priceCents'

const NUM_WORDS: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
}
const NW = Object.keys(NUM_WORDS).join('|')
const UNIT_WORDS = 'rolos?|carretei?s|carretel|bobinas?|unidades?|un'
const COUNT = `\\d{1,3}|${NW}`
const countOf = (w: string): number => (/^\d/.test(w) ? Number(w) : NUM_WORDS[w])

const LEADING_VERB_RE = /^\s*(?:comprei|compramos|comprou|peguei|recebi|chegou|chegaram|adicionar|adicione|lancar|lance|entrada)\b/
const STOP_WORDS = new Set([
  'comprei', 'compramos', 'comprou', 'peguei', 'recebi', 'chegou', 'chegaram', 'adicionar', 'adicione', 'lancar', 'lance', 'entrada',
  'de', 'da', 'do', 'das', 'dos', 'por', 'cada', 'e', 'a', 'o', 'as', 'os', 'no', 'na', 'nos', 'nas', 'em', 'com', 'pelo', 'pela',
  'carretel', 'carreteis', 'rolo', 'rolos', 'bobina', 'bobinas', 'unidade', 'unidades', 'un', 'filamento', 'filamentos',
  'total', 'paguei', 'custou', 'custa', 'saiu', 'valor', 'preco', 'r$', 'um', 'uma', 'reais', 'real', 'rs',
])

const WEIGHT_RE = /(?<![\d.,])(\d+(?:[.,]\d+)*)\s*(kg|gramas?|gr|g)\b/i
const MONEY_RE = /R\$\s*(\d+(?:[.,]\d+)*)/i
const NUMBER_RE = /(?<![\w.,])(\d+(?:[.,]\d+)*)(?![\w.,])/g
const TOTAL_COUNT_RE = new RegExp(`(?<![\\w.,])(?:r\\$\\s*)?(\\d+(?:[.,]\\d+)*)\\s+(?:nos|nas|os|as|pelos|pelas|em|por)\\s+(${COUNT})\\b(?!\\s*(?:kg|g|gr|gramas?)\\b)`)
const TOTAL_WORD_RE = /\b(?:total|ao todo|no total|paguei)\b/
const UNIT_QTY_RE = new RegExp(`(?<![\\d.,\\w])(${COUNT})\\s+(?:${UNIT_WORDS})\\b`)
const X_AFTER_RE = /(?<![\w.,])(\d{1,3})\s*[x×](?![a-z0-9])/
/** "4x 89" ou "89 x 3": par número × número. */
const X_PAIR_RE = /(?<![\w.,])(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)(?![\w.,])/
const X_BEFORE_RE = /(?<![\w.,])[x×]\s*(\d{1,3})(?![\d.,a-z])/
const LEAD_QTY_RE = new RegExp(`^\\s*(${COUNT})(?![\\d.,])(?!\\s*(?:kg|g|gr|gramas?)\\b)(?=\\s|$)`)
/** "(3)" ou "(3 un)": quantidade entre parênteses no fim da compra. */
const PAREN_QTY_RE = new RegExp(`\\(\\s*(\\d{1,3})\\s*(${UNIT_WORDS}|x)?\\s*\\)`)
const CADA_RE = /(\d+(?:[.,]\d+)*)\s*cada\b/
const POR_RE = /\b(?:por|a|custou|custa|saiu|valor|preco)\s+(\d+(?:[.,]\d+)*)(?![\w.,])(?!\s*(?:kg|g|gr|gramas?|x|×|un\b|unidades?|rolos?|carret|bobina))/

/** Pesos de carretel plausíveis (g) e kg: um número solto igual a algum deles pode ser peso, não preço. */
const PLAUSIBLE_G = new Set([100, 200, 250, 300, 500, 750, 800, 1000, 1500, 2000, 2500, 3000, 5000])
const mayBeWeight = (n: number) => PLAUSIBLE_G.has(n) || (n > 0 && n <= 5 && (Number.isInteger(n) || n * 2 === Math.round(n * 2)))

function take(s: string, m: RegExpExecArray): string {
  return s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
}

/**
 * Divide uma linha em compras: separa em " e " ou vírgula (não a decimal de "1,5") só quando os dois
 * trechos têm um tipo de filamento; trechos sem tipo ("Voolt, 79") ficam com a compra anterior.
 */
function splitPurchases(raw: string, hints?: ParsedStockHints): string[] {
  const parts = raw.split(/(\s+e\s+|,(?!\d)\s*)/i)
  if (parts.length < 3) return [raw]
  const types = typeCandidates(hints).map((t) => phraseRe(fold(t)))
  const hasType = (p: string) => types.some((re) => re.test(fold(p)))
  const groups: string[] = [parts[0]]
  for (let i = 1; i < parts.length; i += 2) {
    const sep = parts[i]
    const p = parts[i + 1] ?? ''
    if (hasType(p) && hasType(groups[groups.length - 1])) groups.push(p)
    else groups[groups.length - 1] += sep + p
  }
  return groups.length > 1 ? groups.map((g) => g.trim()) : [raw]
}

function parseFreeLine(raw: string, lineNo: number, hints?: ParsedStockHints): ParsedStockLine {
  // diâmetro ("1,75mm", "1.75 mm", "2,85mm") não é marca nem preço: sai antes de ler o resto
  let s = raw.replace(/(?<![\d.,])(?:1[.,]75|2[.,]85|3[.,]00?)\s*mm\b/gi, ' ')
  const f = () => fold(s)
  const run = (re: RegExp) => re.exec(f())
  const uncertain = new Set<UncertainField>()
  let netG: number | undefined
  let priceN: number | null = null
  let total = false
  const qtys: number[] = []

  // total: "267 nos 3", "total 267", "paguei 267"
  const tc = run(TOTAL_COUNT_RE)
  if (tc) {
    priceN = parseBrNumber(tc[1])
    qtys.push(countOf(tc[2]))
    total = true
    s = take(s, tc)
  }
  let tw: RegExpExecArray | null
  while ((tw = run(TOTAL_WORD_RE))) {
    total = true
    s = take(s, tw)
  }

  const w = run(WEIGHT_RE)
  let weightLeads = false
  if (w) {
    netG = weightFrom(w[1], w[2])
    weightLeads = f().slice(0, w.index).replace(LEADING_VERB_RE, '').trim() === ''
    s = take(s, w)
  }

  // "(3)": sem unidade é palpite de quantidade (não preço); com unidade é a quantidade
  const paren = run(PAREN_QTY_RE)
  if (paren) {
    qtys.push(Number(paren[1]))
    if (!paren[2]) uncertain.add('quantity')
    s = take(s, paren)
  }

  // "4x 89" / "89 x 3": o inteiro até 50 é a quantidade e o outro o preço; se não der para saber, os dois em dúvida
  const pair = run(X_PAIR_RE)
  if (pair) {
    const a = parseBrNumber(pair[1])
    const b = parseBrNumber(pair[2])
    const isQty = (n: number | null) => n !== null && Number.isInteger(n) && n >= 1 && n <= 50
    if (a !== null && b !== null) {
      let q: number
      let p: number
      if (isQty(a) && !isQty(b)) [q, p] = [a, b]
      else if (isQty(b) && !isQty(a)) [q, p] = [b, a]
      else {
        ;[q, p] = [a, b]
        uncertain.add('quantity')
        uncertain.add('priceCents')
      }
      qtys.push(q)
      if (priceN === null) priceN = p
      s = take(s, pair)
    }
  }

  const money = run(MONEY_RE)
  if (money) {
    const n = parseBrNumber(money[1])
    if (n !== null && priceN === null) {
      priceN = n
    }
    s = take(s, money)
  }
  for (const re of [CADA_RE, POR_RE]) {
    const m = run(re)
    if (!m) continue
    const n = parseBrNumber(m[1])
    if (n !== null && priceN === null) {
      priceN = n
      s = take(s, m)
    }
  }

  // quantidade
  const unitQ = run(UNIT_QTY_RE)
  if (unitQ) {
    qtys.push(countOf(unitQ[1]))
    s = take(s, unitQ)
  }
  const xq = run(X_AFTER_RE) ?? run(X_BEFORE_RE)
  if (xq) {
    qtys.push(Number(xq[1]))
    s = take(s, xq)
  }
  const lv = run(LEADING_VERB_RE)
  if (lv) s = s.slice(lv[0].length)
  const lead = run(LEAD_QTY_RE)
  if (lead) {
    qtys.push(countOf(lead[1]))
    s = s.slice(lead[0].length)
  }
  const mentionsUnits = new RegExp(`\\b(?:${UNIT_WORDS})\\b`).test(fold(raw)) && !/\b(?:un)\b/.test('')

  // marca conhecida
  let brand: string | undefined
  for (const b of [...(hints?.brands ?? [])].filter((x) => x.trim()).sort((a, b2) => b2.length - a.length)) {
    const m = phraseRe(fold(b)).exec(f())
    if (m) {
      brand = b.trim()
      s = take(s, m)
      break
    }
  }

  // tipo
  let type: string | undefined
  for (const t of typeCandidates(hints)) {
    const m = phraseRe(fold(t)).exec(f())
    if (m) {
      type = t
      // "compre 3 PETG": número logo antes do tipo, depois de palavra desconhecida = quantidade em dúvida
      const before = qtys.length ? null : /(?:^|\s)(\d{1,2})\s*$/.exec(f().slice(0, m.index))
      s = take(s, m)
      if (before) {
        qtys.push(Number(before[1]))
        uncertain.add('quantity')
        s = s.slice(0, before.index) + ' ' + s.slice(before.index + before[0].length)
      }
      break
    }
  }
  if (!type) return { ok: false, lineNo, raw }

  let quantity = qtys[0] ?? 1
  if (new Set(qtys).size > 1) uncertain.add('quantity')
  else if (!qtys.length && (mentionsUnits || weightLeads)) uncertain.add('quantity')
  if (quantity <= 0 || quantity > 50) {
    if (quantity <= 0) quantity = 1
    uncertain.add('quantity')
  }

  // cor
  let colorName: string | undefined
  let colorHex: string | undefined
  const hexM = /#[0-9a-f]{6}\b/i.exec(s)
  if (hexM) {
    colorHex = hexM[0].toLowerCase()
    s = take(s, hexM)
  }
  const colorPhrases = [
    ...(hints?.colorNames ?? []).filter((c) => c.trim()).map((c) => ({ phrase: fold(squash(c)), display: squash(c), hint: true })),
    ...COLORS.flatMap((c) => c.names.map((n) => ({ phrase: n, display: '', hint: false }))),
  ].sort((a, b) => b.phrase.length - a.phrase.length || Number(b.hint) - Number(a.hint))
  for (const c of colorPhrases) {
    const m = phraseRe(c.phrase).exec(f())
    if (m) {
      colorName = c.hint ? c.display : capitalize(squash(s.slice(m.index, m.index + m[0].length)))
      s = take(s, m)
      break
    }
  }
  // segunda cor ("preto e branco"): junta as duas na ordem do texto e deixa a quantidade em dúvida
  if (colorName) {
    for (const c of colorPhrases) {
      const m = phraseRe(c.phrase).exec(f())
      if (!m) continue
      const second = c.hint ? c.display : capitalize(squash(s.slice(m.index, m.index + m[0].length)))
      const firstAt = fold(raw).search(phraseRe(fold(squash(colorName))))
      const secondAt = fold(raw).search(phraseRe(c.phrase))
      colorName = secondAt >= 0 && firstAt > secondAt ? `${second} e ${colorName}` : `${colorName} e ${second}`
      colorHex = undefined
      s = take(s, m)
      uncertain.add('quantity')
      break
    }
  }

  // números soltos que sobraram: preço (ou dúvida)
  const rest = [...s.matchAll(NUMBER_RE)]
  const restNums = rest.map((m) => ({ n: parseBrNumber(m[1]), m })).filter((x): x is typeof x & { n: number } => x.n !== null)
  for (const x of [...restNums].reverse()) s = s.slice(0, x.m.index) + ' ' + s.slice((x.m.index ?? 0) + x.m[0].length)
  if (restNums.length) {
    if (priceN === null) {
      priceN = restNums[restNums.length - 1].n
      if (restNums.length > 1) uncertain.add('priceCents')
      else if (netG === undefined && !total && mayBeWeight(priceN)) {
        uncertain.add('priceCents')
        uncertain.add('netG')
      }
    } else uncertain.add('priceCents') // sobrou número além do preço já achado
  }

  let priceCents: number | undefined
  if (priceN !== null) {
    priceCents = toCents(priceN)
    if (total) {
      priceCents = Math.round(priceCents / quantity)
      uncertain.add('priceCents')
      uncertain.add('quantity') // a divisão depende da quantidade: as duas ficam para conferir
    }
  }

  // o que sobra, sem palavras de ligação, vira marca
  if (!brand) {
    const left = s
      .split(/\s+/)
      .filter((t) => t && !STOP_WORDS.has(fold(t).replace(/^[\s,;:/|()\-–—]+|[\s,;:/|()\-–—]+$/g, '')))
      .join(' ')
      .replace(/^[\s\-–—,;:/|()]+|[\s\-–—,;:/|()]+$/g, '')
    if (left) brand = left
  }

  const out: Extract<ParsedStockLine, { ok: true }> = { ok: true, lineNo, raw, type: canonicalType(type, hints), quantity }
  if (brand) out.brand = brand
  if (colorName) out.colorName = colorName
  if (colorHex) out.colorHex = colorHex
  else if (colorName) {
    const hex = hexByName(colorName)
    if (hex) {
      out.colorHex = hex
      out.colorEstimated = true
    }
  }
  if (netG !== undefined) out.netG = netG
  if (priceCents !== undefined) out.priceCents = priceCents
  if (uncertain.size) out.uncertain = [...uncertain]
  return out
}

// ---------- tabela ----------

const HEADER_WORDS: Record<string, StockColumn> = {
  marca: 'brand', tipo: 'type', material: 'type', cor: 'color', hex: 'hex', 'cor hex': 'hex', hexadecimal: 'hex',
  peso: 'weight', gramas: 'weight', preco: 'price', valor: 'price', qtd: 'qty', quantidade: 'qty', qtde: 'qty',
}

function headerColumn(cell: string): StockColumn {
  const key = squash(fold(cell).replace(/\(.*?\)/g, '').replace(/[.:]/g, ''))
  return HEADER_WORDS[key] ?? 'ignore'
}

function parseTableRow(cells: string[], columns: StockColumn[], raw: string, lineNo: number, hints?: ParsedStockHints): ParsedStockLine {
  const get = (col: StockColumn) => {
    const i = columns.indexOf(col)
    return i >= 0 ? (cells[i] ?? '').trim() : ''
  }
  const typeCell = get('type')
  if (!typeCell) return { ok: false, lineNo, raw }
  const out: Extract<ParsedStockLine, { ok: true }> = { ok: true, lineNo, raw, type: canonicalType(typeCell, hints), quantity: 1 }
  const brand = get('brand')
  if (brand) out.brand = brand
  const color = get('color')
  let hex = get('hex')
  if (color) {
    if (/^#[0-9a-f]{6}$/i.test(color)) hex = hex || color
    else out.colorName = color
  }
  if (/^#?[0-9a-f]{6}$/i.test(hex)) {
    out.colorHex = (hex.startsWith('#') ? hex : `#${hex}`).toLowerCase()
  } else if (out.colorName) {
    const est = hexByName(out.colorName)
    if (est) {
      out.colorHex = est
      out.colorEstimated = true
    }
  }
  const weight = get('weight')
  if (weight) {
    const m = /^(\d+(?:[.,]\d+)*)\s*(kg|gramas?|gr|g)?$/i.exec(weight)
    if (m) {
      const g = weightFrom(m[1], m[2])
      if (g !== undefined) out.netG = g
    }
  }
  const price = get('price')
  if (price) {
    const n = parseBrNumber(price)
    if (n !== null) out.priceCents = toCents(n)
  }
  const qty = /\d+/.exec(get('qty'))
  if (qty && Number(qty[0]) > 0) out.quantity = Number(qty[0])
  return out
}

// ---------- entrada ----------

/**
 * "2x PLA preto, 1x PLA branco, Voolt, 79": marca e preço no fim valem para as compras da mesma linha que
 * não têm os seus. A marca passa direto; o preço passa em dúvida (pode ser por carretel ou o total).
 */
function shareTail(parts: ParsedStockLine[]): ParsedStockLine[] {
  const last = parts[parts.length - 1]
  if (parts.length < 2 || !last.ok) return parts
  let sharedPrice = false
  const out = parts.map((p, i) => {
    if (i === parts.length - 1 || !p.ok) return p
    const q = { ...p }
    if (!q.brand && last.brand) q.brand = last.brand
    if (q.priceCents === undefined && last.priceCents !== undefined) {
      q.priceCents = last.priceCents
      q.uncertain = [...new Set([...(q.uncertain ?? []), 'priceCents' as const])]
      sharedPrice = true
    }
    return q
  })
  if (sharedPrice) out[out.length - 1] = { ...last, uncertain: [...new Set([...(last.uncertain ?? []), 'priceCents' as const])] }
  return out
}

export function parseStockList(text: string, hints?: ParsedStockHints): ParsedStockList {
  const all = text.split(/\r\n|\r|\n/).map((raw, i) => ({ raw: raw.trim(), lineNo: i + 1 })).filter((l) => l.raw !== '')
  if (!all.length) return { format: 'empty', header: null, columns: [], lines: [] }

  const withSep = (sep: string) => all.filter((l) => l.raw.includes(sep)).length
  const sep = withSep('\t') * 2 > all.length ? '\t' : withSep(';') * 2 > all.length ? ';' : null

  if (!sep) {
    return {
      format: 'list',
      header: null,
      columns: [],
      lines: all.flatMap((l) => shareTail(splitPurchases(l.raw, hints).map((part) => parseFreeLine(part, l.lineNo, hints)))),
    }
  }

  const rows = all.map((l) => ({ ...l, cells: l.raw.split(sep).map((c) => c.trim()) }))
  const headerCols = rows[0].cells.map(headerColumn)
  const detected = headerCols.filter((c) => c !== 'ignore').length >= 2
  const columns = detected ? headerCols : DEFAULT_COLUMNS
  const body = (detected ? rows.slice(1) : rows).filter((r) => r.cells.some((c) => c !== ''))
  return {
    format: 'table',
    header: detected ? 'detected' : 'assumed',
    columns,
    lines: body.map((r) => parseTableRow(r.cells, columns, r.raw, r.lineNo, hints)),
  }
}
