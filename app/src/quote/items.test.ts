import { describe, expect, test } from 'vitest'
import type { Quote } from '../domain/types'
import { effectivePdfStyle, hasImages, itemDisplayName, newQuoteItem, normalizeQuote, quoteTitle, showImagesOf } from './items'

const legacy = {
  id: 'q1', updatedAt: '', deleted: false, customer: 'Ana', description: 'Vaso', channelId: 'c',
  quantity: 2, printerId: 'p', printHours: 1.5, laborHours: 0.5, materials: [{ filamentId: 'f', grams: 40 }],
  packagingCents: 200, shippingCents: 0, overrides: {}, finalPriceCents: 3001, status: 'draft',
  publicToken: 't', pdfUrl: null, snapshot: null, createdAt: '',
} as unknown as Quote

describe('normalizeQuote', () => {
  test('registro antigo vira 1 item com os mesmos valores', () => {
    const q = normalizeQuote(legacy)
    expect(q.items).toHaveLength(1)
    expect(q.items[0]).toMatchObject({ name: 'Vaso', printerId: 'p', printHours: 1.5, laborHours: 0.5, quantity: 2, materials: [{ filamentId: 'f', grams: 40 }] })
    expect(q.items[0].unitPriceCents).toBe(1501) // round(3001 / 2)
  })
  test('sem preço editado, unitPriceCents fica null', () => {
    expect(normalizeQuote({ ...legacy, finalPriceCents: null }).items[0].unitPriceCents).toBeNull()
  })
  test('registro novo com items fica como está', () => {
    const items = [newQuoteItem('p', 'f')]
    expect(normalizeQuote({ ...legacy, items }).items).toBe(items)
  })
  test('registro antigo sem materiais vira 1 item vazio', () => {
    const q = normalizeQuote({ ...legacy, materials: undefined, printerId: undefined } as unknown as Quote)
    expect(q.items[0]).toMatchObject({ printerId: '', materials: [], quantity: 2 })
  })
})

test('newQuoteItem cria item de 1 unidade com um filamento', () => {
  expect(newQuoteItem('p', 'f')).toMatchObject({ name: '', printerId: 'p', printHours: 0, laborHours: 0, quantity: 1, materials: [{ filamentId: 'f', grams: 0 }], unitPriceCents: null })
})

test('nomes e título', () => {
  expect(itemDisplayName({ name: '' }, 1)).toBe('Item 2')
  expect(itemDisplayName({ name: 'Pé' }, 0)).toBe('Pé')
  expect(quoteTitle({ description: 'Mesa', items: [{ name: 'Pé' }] })).toBe('Mesa')
  expect(quoteTitle({ description: '', items: [{ name: 'Pé' }, { name: 'Tampo' }, { name: '' }] })).toBe('Pé e mais 2 itens')
  expect(quoteTitle({ description: '', items: [{ name: 'Pé' }, { name: 'Tampo' }] })).toBe('Pé e mais 1 item')
  expect(quoteTitle({ description: '', items: [{ name: '' }] })).toBe('')
})

const img = { dataUrl: 'data:image/jpeg;base64,AAA', source: 'upload' as const }
test('showImagesOf e effectivePdfStyle', () => {
  expect(hasImages([{ image: null }, { image: img }])).toBe(true)
  expect(showImagesOf({ items: [{ image: img }] })).toBe(true)
  expect(showImagesOf({ showImages: false, items: [{ image: img }] })).toBe(false)
  expect(showImagesOf({ showImages: true, items: [{ image: null }] })).toBe(false)
  expect(effectivePdfStyle({ pdfStyle: 'vitrine', items: [{ image: null }] }, { pdfStyle: 'claro' })).toBe('placa')
  expect(effectivePdfStyle({ pdfStyle: null, items: [{ image: img }] }, { pdfStyle: 'claro' })).toBe('claro')
  expect(effectivePdfStyle({ pdfStyle: 'vitrine', items: [{ image: img }] }, { pdfStyle: 'claro' })).toBe('vitrine')
  expect(effectivePdfStyle({ items: [{ image: img }] }, {})).toBe('placa')
})

test('normalizeQuote mantém a imagem dos itens', () => {
  const q = { ...legacy, items: [{ ...newQuoteItem('p', 'f'), image: img }] } as Quote
  expect(normalizeQuote(q).items[0].image).toEqual(img)
})
