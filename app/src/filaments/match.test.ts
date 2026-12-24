import { describe, expect, test } from 'vitest'
import type { Filament } from '../domain/types'
import { colorDistance, findFilamentMatch, normalizeBrand, normalizeText, normalizeType } from './match'

let n = 0
const fil = (o: Partial<Filament>): Filament => ({
  id: `f${++n}`, updatedAt: '', deleted: false, brand: 'Voolt3D', type: 'PLA', colorName: 'Branco', colorHex: '#FFFFFF',
  pricePaidCents: 10000, spoolWeightG: 1000, archived: false, ...o,
})

describe('normalização', () => {
  test('texto: caixa, acento, espaços', () => {
    expect(normalizeText('  Vermelho   Ônix ')).toBe('vermelho onix')
    expect(normalizeBrand('  SÚNLU ')).toBe('sunlu')
  })
  test('tipo: PLA+ = pla plus = Pla-Plus', () => {
    const k = normalizeType('PLA+')
    for (const s of ['pla plus', 'PLA Plus', 'Pla-Plus', ' pla  +']) expect(normalizeType(s)).toBe(k)
    expect(normalizeType('PETG')).not.toBe(normalizeType('PLA'))
  })
})

describe('findFilamentMatch', () => {
  test('igual por hex próximo', () => {
    const a = fil({ colorHex: '#FFFFFF' })
    const r = findFilamentMatch({ brand: 'voolt3d', type: 'pla', colorHex: '#F8F8F8' }, [a])
    expect(r.kind).toBe('igual')
    if (r.kind === 'igual') expect(r.filament.id).toBe(a.id)
  })
  test('igual por nome de cor, sem hex', () => {
    const a = fil({ colorName: 'Verde Água' })
    expect(findFilamentMatch({ brand: 'Voolt3D', type: 'PLA', colorName: 'verde agua' }, [a]).kind).toBe('igual')
  })
  test('dois que casam viram parecidos', () => {
    const r = findFilamentMatch({ brand: 'Voolt3D', type: 'PLA', colorHex: '#FFFFFF' }, [fil({}), fil({ colorHex: '#FEFEFE' })])
    expect(r.kind).toBe('parecidos')
    expect(r.candidates).toHaveLength(2)
  })
  test('sem marca nunca é igual', () => {
    expect(findFilamentMatch({ type: 'PLA', colorHex: '#FFFFFF' }, [fil({})]).kind).toBe('parecidos')
  })
  test('outra marca, mesma cor: parecidos', () => {
    expect(findFilamentMatch({ brand: 'Sunlu', type: 'PLA', colorHex: '#FFFFFF' }, [fil({})]).kind).toBe('parecidos')
  })
  test('outro tipo: novo', () => {
    const r = findFilamentMatch({ brand: 'Voolt3D', type: 'PETG', colorHex: '#FFFFFF' }, [fil({})])
    expect(r).toEqual({ kind: 'novo', candidates: [] })
  })
  test('PLA+ casa PLA Plus', () => {
    expect(findFilamentMatch({ brand: 'Voolt3D', type: 'PLA+', colorHex: '#FFFFFF' }, [fil({ type: 'PLA Plus' })]).kind).toBe('igual')
  })
  test('inativo e deletado ignorados', () => {
    const r = findFilamentMatch({ brand: 'Voolt3D', type: 'PLA', colorHex: '#FFFFFF' }, [fil({ archived: true }), fil({ deleted: true })])
    expect(r.kind).toBe('novo')
  })
  test('limite de 5 e ordem: marca igual primeiro, depois menor distância', () => {
    const others = [1, 2, 3, 4, 5, 6].map((i) => fil({ brand: 'Outra', colorName: `c${i}`, colorHex: `#${(255 - i * 8).toString(16)}FFFF` }))
    const mine = fil({ brand: 'Voolt3D', colorName: 'Longe', colorHex: '#C0C0FF' })
    const r = findFilamentMatch({ brand: 'Voolt3D', type: 'PLA', colorHex: '#FFFFFF' }, [...others, mine])
    expect(r.kind).toBe('parecidos')
    expect(r.candidates).toHaveLength(5)
    expect(r.candidates[0].id).toBe(mine.id)
    const d = r.candidates.slice(1).map((f) => colorDistance(f.colorHex, '#FFFFFF'))
    expect(d).toEqual([...d].sort((x, y) => x - y))
  })
})

describe('nome de cor decide', () => {
  test('mesma marca com outra cor: novo, com o existente só para escolha manual', () => {
    const preto = fil({ brand: 'Voolt', colorName: 'Preto', colorHex: '#1a1a1a' })
    for (const [colorName, colorHex] of [['Branco', '#f5f5f5'], ['Vermelho', '#d32f2f'], ['Azul', '#1976d2']]) {
      const r = findFilamentMatch({ brand: 'Voolt', type: 'PLA', colorName, colorHex }, [preto])
      expect(r.kind).toBe('novo')
      expect(r.candidates.map((f) => f.id)).toEqual([preto.id])
    }
  })
  test('"Transparente" não é "Branco" mesmo com amostra quase igual', () => {
    const branco = fil({ type: 'PETG', colorName: 'Branco', colorHex: '#f5f5f5' })
    expect(findFilamentMatch({ brand: 'Voolt3D', type: 'PETG', colorName: 'Transparente', colorHex: '#e8f1f5' }, [branco]).kind).toBe('novo')
    expect(findFilamentMatch({ type: 'PETG', colorName: 'Transparente', colorHex: '#e8f1f5' }, [branco]).kind).toBe('novo')
  })
  test('nome igual vem antes de distância de cor', () => {
    const gelo = fil({ colorName: 'Branco gelo', colorHex: '#f5f5f5' })
    const branco = fil({ colorName: 'Branco', colorHex: '#ffffff' })
    const r = findFilamentMatch({ type: 'PLA', colorName: 'Branco', colorHex: '#f5f5f5' }, [gelo, branco])
    expect(r.kind).toBe('parecidos')
    expect(r.candidates.map((f) => f.id)).toEqual([branco.id, gelo.id])
  })
  test('sinônimos da tabela casam (Branca = Branco = White)', () => {
    const a = fil({ colorName: 'Branca', colorHex: '#ffffff' })
    expect(findFilamentMatch({ brand: 'Voolt3D', type: 'PLA', colorName: 'white' }, [a]).kind).toBe('igual')
  })
  test('material diferente nunca casa', () => {
    expect(findFilamentMatch({ brand: 'Voolt3D', type: 'PETG', colorName: 'Branco' }, [fil({})])).toEqual({ kind: 'novo', candidates: [] })
  })
})
