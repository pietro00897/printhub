import { describe, expect, test } from 'vitest'
import { CalcError } from './calculateQuote'
import { assertChannel, bandFor, channelFeeCents, priceForNet, type ChannelFees } from './channelFees'

// Shopee 2026, segundo vendedores: até 79,99 = 20% + 4,50; até 99,99 = 14% + 16; até 199,99 = 14% + 20; acima = 14% + 26.
const shopee: ChannelFees = {
  commissionPct: 14,
  fixedFeeCents: 2600,
  feePer: 'unit',
  tiers: [
    { upToCents: 7999, commissionPct: 20, fixedFeeCents: 450 },
    { upToCents: 9999, commissionPct: 14, fixedFeeCents: 1600 },
    { upToCents: 19999, commissionPct: 14, fixedFeeCents: 2000 },
  ],
}

describe('faixas do canal', () => {
  test('cada preço cai na sua faixa; acima da última vale a comissão do canal', () => {
    expect(bandFor(shopee, 5000)).toMatchObject({ commissionPct: 20, fixedFeeCents: 450 })
    expect(bandFor(shopee, 7999)).toMatchObject({ commissionPct: 20, fixedFeeCents: 450 })
    expect(bandFor(shopee, 8000)).toMatchObject({ commissionPct: 14, fixedFeeCents: 1600 })
    expect(bandFor(shopee, 15000)).toMatchObject({ fixedFeeCents: 2000 })
    expect(bandFor(shopee, 25000)).toMatchObject({ commissionPct: 14, fixedFeeCents: 2600 })
  })

  test('faixas fora de ordem, repetidas ou com limite zero são ignoradas ou ordenadas', () => {
    const c: ChannelFees = { commissionPct: 10, fixedFeeCents: 0, tiers: [{ upToCents: 5000, commissionPct: 5, fixedFeeCents: 0 }, { upToCents: 0, commissionPct: 99, fixedFeeCents: 0 }, { upToCents: 1000, commissionPct: 1, fixedFeeCents: 0 }, { upToCents: 1000, commissionPct: 2, fixedFeeCents: 0 }] }
    expect(bandFor(c, 500).commissionPct).toBe(1)
    expect(bandFor(c, 3000).commissionPct).toBe(5)
    expect(bandFor(c, 9000).commissionPct).toBe(10)
  })

  test('comissão de 100% numa faixa é erro', () => {
    expect(() => assertChannel({ ...shopee, tiers: [{ upToCents: 100, commissionPct: 100, fixedFeeCents: 0 }] })).toThrow(CalcError)
  })
})

describe('taxas', () => {
  test('canal antigo (sem faixas, sem feePer): comissão sobre o total e taxa fixa uma vez', () => {
    const c = { commissionPct: 14, fixedFeeCents: 675 }
    expect(channelFeeCents(c, [{ unitCents: 1000, quantity: 3 }], 3000)).toBe(420 + 675)
  })

  test('taxa por unidade: cada unidade paga a taxa fixa', () => {
    const c: ChannelFees = { commissionPct: 10, fixedFeeCents: 400, feePer: 'unit' }
    expect(channelFeeCents(c, [{ unitCents: 1000, quantity: 3 }], 3000)).toBe(300 + 1200)
  })

  test('faixas por unidade: a faixa é a do preço de cada unidade, não do pedido', () => {
    // 2 × R$ 50 (20% + 4,50 cada) e 1 × R$ 150 (14% + 20)
    const fee = channelFeeCents(shopee, [{ unitCents: 5000, quantity: 2 }, { unitCents: 15000, quantity: 1 }], 25000)
    expect(fee).toBe(2 * (1000 + 450) + (2100 + 2000))
  })

  test('faixas por pedido: a faixa é a do total', () => {
    const c: ChannelFees = { ...shopee, feePer: 'order' }
    expect(channelFeeCents(c, [{ unitCents: 5000, quantity: 2 }], 10000)).toBe(1400 + 2000)
  })
})

describe('preço que deixa o líquido pedido', () => {
  test('sem faixas é (líquido + taxa) ÷ (1 − comissão)', () => {
    expect(priceForNet({ commissionPct: 20, fixedFeeCents: 400 }, 3600)).toBeCloseTo(5000, 6)
  })

  test('resolve a faixa: o preço cai dentro da faixa que o gerou', () => {
    // líquido de R$ 30: faixa 1 dá (30 + 4,50) / 0,8 = 43,125
    expect(priceForNet(shopee, 3000)).toBeCloseTo(4312.5, 6)
    // líquido de R$ 100: faixa 3 dá (100 + 20) / 0,86 = 139,53
    const p = priceForNet(shopee, 10000)
    expect(p).toBeCloseTo(13953.49, 1)
    expect(bandFor(shopee, p).fixedFeeCents).toBe(2000)
  })

  test('escolhe a faixa consistente mais barata e, no vão, o primeiro centavo da faixa de cima', () => {
    // líquido de R$ 60: faixa 1 pediria (60 + 4,5)/0,8 = 80,63 (fora dela, que vai até 79,99);
    // faixa 2 pediria (60 + 16)/0,86 = 88,37, que está dentro dela. Fica 88,37.
    expect(priceForNet(shopee, 6000)).toBeCloseTo(8837.21, 1)
    // líquido de R$ 59: as duas faixas servem (79,38 na 1ª e 87,21 na 2ª): fica a mais barata.
    expect(priceForNet(shopee, 5900)).toBeCloseTo(7937.5, 6)
    // Faixas em que a de cima começa mais cara que o necessário: usa o começo da faixa.
    const c: ChannelFees = { commissionPct: 0, fixedFeeCents: 0, tiers: [{ upToCents: 1000, commissionPct: 50, fixedFeeCents: 0 }] }
    // líquido de R$ 6: faixa 1 pediria R$ 12 (fora); acima de R$ 10, 0% pede R$ 6 → sobe para 10,01.
    expect(priceForNet(c, 600)).toBe(1001)
  })

  test('o líquido no preço resolvido nunca fica abaixo do pedido', () => {
    for (let net = 100; net < 30000; net += 137) {
      const p = Math.ceil(priceForNet(shopee, net))
      const fee = channelFeeCents(shopee, [{ unitCents: p, quantity: 1 }], p)
      expect(p - fee).toBeGreaterThanOrEqual(net - 1e-6)
    }
  })
})
