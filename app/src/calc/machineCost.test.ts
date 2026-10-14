import { describe, expect, test } from 'vitest'
import { machineCost, type MachineInput } from './machineCost'

const base: MachineInput = {
  materials: [{ grams: 100, pricePerKgCents: 12000 }],
  printHours: 5,
  printer: { powerW: 150, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 50 },
  energyCentsPerKwh: 90,
}

describe('machineCost', () => {
  test('caso base, sem arredondar', () => {
    const c = machineCost(base)
    expect(c.filament).toBe(1200)
    expect(c.energy).toBeCloseTo(67.5, 5)
    expect(c.wear).toBe(550)
  })

  test('multicolor soma os filamentos', () => {
    const c = machineCost({
      ...base,
      materials: [
        { grams: 50, pricePerKgCents: 12000 },
        { grams: 30, pricePerKgCents: 20000 },
      ],
    })
    expect(c.filament).toBe(1200)
  })

  test('vida útil zero não gera desgaste de compra', () => {
    const c = machineCost({ ...base, printer: { ...base.printer, lifeHours: 0 } })
    expect(c.wear).toBe(250)
  })
})
