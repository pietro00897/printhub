/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'
import { describe, expect, it } from 'vitest'
// ?raw passa pelo plugin do Tailwind (CSS processado); ler o arquivo cru
const css = readFileSync(resolvePath(process.cwd(), 'src/index.css'), 'utf8')

type Theme = 'claro' | 'escuro'
type Tokens = Record<string, string>

const DECL = /--([\w-]+)\s*:\s*(#[0-9a-fA-F]{6}|var\(--[\w-]+\))\s*;/g

function parse(text: string): Tokens {
  const out: Tokens = {}
  for (const m of text.matchAll(DECL)) out[m[1]] = m[2]
  return out
}

const marker = '@media (prefers-color-scheme: dark)'
const cut = css.indexOf(marker)
const light = parse(css.slice(0, cut))
const dark = { ...light, ...parse(css.slice(cut)) }
const maps: Record<Theme, Tokens> = { claro: light, escuro: dark }

function resolve(theme: Theme, name: string, depth = 0): string {
  const v = maps[theme][name]
  if (!v || depth > 5) throw new Error(`token --${name} não encontrado (${theme})`)
  const ref = v.match(/^var\(--([\w-]+)\)$/)
  return ref ? resolve(theme, ref[1], depth + 1) : v
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

function mix(top: string, bottom: string, alpha: number): string {
  const t = rgb(top)
  const b = rgb(bottom)
  return '#' + t.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Cor de um token, ou composição translúcida "token/alpha sobre token". */
type Cor = string | { sobre: string; token: string; alpha: number }
const valor = (theme: Theme, c: Cor): string =>
  typeof c === 'string' ? resolve(theme, c) : mix(resolve(theme, c.token), resolve(theme, c.sobre), c.alpha)
const nome = (c: Cor) => (typeof c === 'string' ? c : `${c.token}/${c.alpha} sobre ${c.sobre}`)

// [frente, fundo, mínimo, tema]  (acrescente pares aqui)
const campoPlaca: Cor = { token: 'color-white', alpha: 0.05, sobre: 'color-plate' } // PricePlate: bg-white/5
const pares: [Cor, Cor, number, Theme | 'ambos'][] = [
  ['color-danger', 'color-zinc-50', 4.5, 'claro'],
  ['color-danger', 'color-white', 4.5, 'claro'],
  ['color-danger', 'color-zinc-100', 4.5, 'claro'],
  ['color-danger', 'color-zinc-950', 4.5, 'escuro'],
  ['color-danger', 'color-zinc-900', 4.5, 'escuro'],
  ['color-graphite-field', campoPlaca, 3, 'ambos'],
  ['color-graphite-loss', 'color-rail', 3, 'ambos'],
  ['color-graphite-ok', 'color-rail', 3, 'ambos'],
  ['color-orange-300', 'color-rail', 3, 'ambos'],
  ['color-graphite-muted', 'color-rail', 3, 'ambos'],
  ['pei', 'color-zinc-50', 3, 'claro'],
  ['pei', 'color-white', 3, 'claro'],
  ['pei', 'color-zinc-100', 3, 'claro'],
  ['pei', 'color-rail', 3, 'ambos'],
  ['pei', 'color-zinc-950', 3, 'escuro'],
  ['pei', 'color-zinc-900', 3, 'escuro'],
  ['color-bed-top', 'color-white', 3, 'claro'],
  ['color-success', 'color-zinc-50', 3, 'claro'],
  ['color-danger', 'color-zinc-50', 3, 'claro'],
  ['color-zinc-500', 'color-zinc-50', 3, 'claro'],
  ['color-orange-700', 'color-zinc-50', 3, 'claro'],
  ['color-success', 'color-zinc-950', 3, 'escuro'],
  ['color-danger', 'color-zinc-950', 3, 'escuro'],
  ['color-zinc-500', 'color-zinc-950', 3, 'escuro'],
  ['color-orange-300', 'color-zinc-950', 3, 'escuro'],
]

describe('contraste WCAG dos tokens', () => {
  for (const [fg, bg, min, tema] of pares) {
    const temas: Theme[] = tema === 'ambos' ? ['claro', 'escuro'] : [tema]
    for (const t of temas) {
      it(`${nome(fg)} x ${nome(bg)} >= ${min} (${t})`, () => {
        const r = ratio(valor(t, fg), valor(t, bg))
        expect(r, `${nome(fg)} ${valor(t, fg)} x ${nome(bg)} ${valor(t, bg)} no tema ${t}: ${r.toFixed(2)} < ${min}`).toBeGreaterThanOrEqual(min)
      })
    }
  }
})

// IA4: campo com dúvida do leitor (âmbar do Tailwind padrão, não definido em index.css). Valores em hex dos tokens do Tailwind 4.
describe('contraste WCAG do campo com dúvida (âmbar)', () => {
  const amber = { 50: '#fffbeb', 200: '#fde68a', 400: '#fbbf24', 700: '#b45309', 900: '#78350f', 950: '#451a03' }
  const white = '#fafbf8' // fundo da superfície no claro (plano de UX)
  const zinc900 = '#2b3238' // superfície no escuro
  const checks: [string, string, string, number][] = [
    ['borda amber-700 sobre a superfície clara', amber[700], white, 3],
    ['borda amber-400 sobre o fundo âmbar escuro', amber[400], mix(amber[950], zinc900, 0.4), 3],
    ['texto zinc-950 sobre amber-50', '#09090b', amber[50], 4.5],
    ['texto zinc-100 sobre amber-950/40', '#f4f4f5', mix(amber[950], zinc900, 0.4), 4.5],
    ['nota amber-900 sobre a superfície clara', amber[900], white, 4.5],
    ['nota amber-200 sobre zinc-900', amber[200], zinc900, 4.5],
  ]
  for (const [nomeCheck, fg, bg, min] of checks) {
    it(`${nomeCheck} >= ${min}`, () => {
      const r = ratio(fg, bg)
      expect(r, `${nomeCheck}: ${r.toFixed(2)} < ${min}`).toBeGreaterThanOrEqual(min)
    })
  }
})
