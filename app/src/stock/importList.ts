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

function take(s: string, m: RegExpExecArray): string {
  return s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
}

const QTY_RE = /^\s*(\d{1,3})(?![\d.,])(?:\s*[x×](?![a-z0-9])|\s+(?:rolos?|carret[eé]is|carretel|unidades?|un)\b)?(?!\s*(?:kg|g|gr|gramas?)\b)(?=\s|$)/i
const WEIGHT_RE = /(?<![\d.,])(\d+(?:[.,]\d+)*)\s*(kg|gramas?|gr|g)\b/i
const MONEY_RE = /R\$\s*(\d+(?:[.,]\d+)*)/i
const NUMBER_RE = /(?<![\w.,])(\d+(?:[.,]\d+)*)(?![\w.,])/g

function parseFreeLine(raw: string, lineNo: number, hints?: ParsedStockHints): ParsedStockLine {
  let s = raw
  let quantity = 1
  let netG: number | undefined
  let priceCents: number | undefined

  const q = QTY_RE.exec(s)
  if (q) {
    quantity = Number(q[1])
    s = s.slice(q[0].length)
  }
  const w = WEIGHT_RE.exec(s)
  if (w) {
    netG = weightFrom(w[1], w[2])
    s = take(s, w)
  }
  const money = MONEY_RE.exec(s)
  if (money) {
    const n = parseBrNumber(money[1])
    if (n !== null) priceCents = toCents(n)
    s = take(s, money)
  }

  // marca conhecida
  let brand: string | undefined
  for (const b of [...(hints?.brands ?? [])].filter((x) => x.trim()).sort((a, b2) => b2.length - a.length)) {
    const m = phraseRe(fold(b)).exec(fold(s))
    if (m) {
      brand = b.trim()
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
      break
    }
  }

  // tipo
  let type: string | undefined
  const fs = fold(s)
  for (const t of typeCandidates(hints)) {
    const m = phraseRe(fold(t)).exec(fs)
    if (m) {
      type = t
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
      break
    }
  }
  if (!type) return { ok: false, lineNo, raw }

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
  const fc = fold(s)
  for (const c of colorPhrases) {
    const m = phraseRe(c.phrase).exec(fc)
    if (m) {
      colorName = c.hint ? c.display : capitalize(squash(s.slice(m.index, m.index + m[0].length)))
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)
      break
    }
  }

  // preço: o número que sobrou
  if (priceCents === undefined) {
    const all = [...s.matchAll(NUMBER_RE)]
    const last = all[all.length - 1]
    if (last) {
      const n = parseBrNumber(last[1])
      if (n !== null) {
        priceCents = toCents(n)
        s = s.slice(0, last.index) + ' ' + s.slice((last.index ?? 0) + last[0].length)
      }
    }
  }

  // o que sobra vira marca
  if (!brand) {
    const left = squash(s).replace(/^[\s\-–—,;:/|()]+|[\s\-–—,;:/|()]+$/g, '')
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

export function parseStockList(text: string, hints?: ParsedStockHints): ParsedStockList {
  const all = text.split(/\r\n|\r|\n/).map((raw, i) => ({ raw: raw.trim(), lineNo: i + 1 })).filter((l) => l.raw !== '')
  if (!all.length) return { format: 'empty', header: null, columns: [], lines: [] }

  const withSep = (sep: string) => all.filter((l) => l.raw.includes(sep)).length
  const sep = withSep('\t') * 2 > all.length ? '\t' : withSep(';') * 2 > all.length ? ';' : null

  if (!sep) {
    return { format: 'list', header: null, columns: [], lines: all.map((l) => parseFreeLine(l.raw, l.lineNo, hints)) }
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
