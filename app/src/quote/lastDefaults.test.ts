import { afterEach, describe, expect, test } from 'vitest'
import type { PrinterProfile, SalesChannel } from '../domain/types'
import { defaultChannelId, defaultPrinterId, LAST_QUOTE_DEFAULTS_KEY, rememberQuoteDefaults } from './lastDefaults'

const printer = (id: string): PrinterProfile => ({ id, name: id, powerW: 100, purchaseCents: 0, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false } as PrinterProfile)
const channel = (id: string, commissionPct: number, fixedFeeCents = 0): SalesChannel => ({ id, name: id, commissionPct, fixedFeeCents, updatedAt: '', deleted: false })

afterEach(() => localStorage.removeItem(LAST_QUOTE_DEFAULTS_KEY))

describe('padrões do orçamento novo', () => {
  test('sem histórico: 1ª impressora e o canal sem comissão nem taxa', () => {
    expect(defaultPrinterId([printer('a'), printer('b')])).toBe('a')
    expect(defaultChannelId([channel('ml', 14, 675), channel('shopee', 20, 400), channel('direta', 0)])).toBe('direta')
    expect(defaultChannelId([channel('ml', 14, 675), channel('shopee', 20, 400)])).toBe('ml')
    expect(defaultChannelId([])).toBe('')
  })

  test('lembra a última impressora e o último canal salvos', () => {
    rememberQuoteDefaults({ printerId: 'b', channelId: 'shopee' })
    expect(defaultPrinterId([printer('a'), printer('b')])).toBe('b')
    expect(defaultChannelId([channel('direta', 0), channel('shopee', 20, 400)])).toBe('shopee')
    // só um dos dois: o outro continua o de antes
    rememberQuoteDefaults({ channelId: 'direta' })
    expect(defaultPrinterId([printer('a'), printer('b')])).toBe('b')
    expect(JSON.parse(localStorage.getItem(LAST_QUOTE_DEFAULTS_KEY)!)).toEqual({ printerId: 'b', channelId: 'direta' })
  })

  test('id lembrado que não existe mais cai no padrão', () => {
    rememberQuoteDefaults({ printerId: 'apagada', channelId: 'apagado' })
    expect(defaultPrinterId([printer('a')])).toBe('a')
    expect(defaultChannelId([channel('ml', 14, 675), channel('direta', 0)])).toBe('direta')
  })

  test('valor estragado no armazenamento é ignorado', () => {
    localStorage.setItem(LAST_QUOTE_DEFAULTS_KEY, '{quebrado')
    expect(defaultPrinterId([printer('a')])).toBe('a')
    localStorage.setItem(LAST_QUOTE_DEFAULTS_KEY, JSON.stringify({ printerId: 5 }))
    expect(defaultPrinterId([printer('a')])).toBe('a')
  })
})
