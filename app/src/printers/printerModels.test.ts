import { expect, test } from 'vitest'
import { MODELS_NOTE, PRINTER_MODELS, findModel, modelFields, printerFromModel } from './printerModels'

test('traz os modelos comuns pedidos, com ids únicos', () => {
  const names = PRINTER_MODELS.map((m) => m.name)
  for (const n of ['Bambu Lab A1 Mini', 'Bambu Lab A1', 'Bambu Lab P1S', 'Bambu Lab X1 Carbon', 'Creality Ender 3 V3 SE', 'Creality Ender 3 V3 KE', 'Creality K1', 'Creality K1C',
    'Elegoo Neptune 4', 'Elegoo Neptune 4 Pro', 'Flashforge Adventurer 5M', 'Flashforge AD5X', 'Prusa MK4', 'Anycubic Kobra 2', 'Anycubic Kobra 3']) {
    expect(names).toContain(n)
  }
  expect(new Set(PRINTER_MODELS.map((m) => m.id)).size).toBe(PRINTER_MODELS.length)
})

test('valores em faixas plausíveis (estimativas conservadoras)', () => {
  for (const m of PRINTER_MODELS) {
    expect(m.powerW).toBeGreaterThanOrEqual(60)
    expect(m.powerW).toBeLessThanOrEqual(200)
    expect(m.purchaseCents).toBeGreaterThanOrEqual(100000)
    expect(m.purchaseCents).toBeLessThanOrEqual(1500000)
    expect(m.lifeHours).toBeGreaterThanOrEqual(3000)
    expect(Number.isInteger(m.purchaseCents)).toBe(true)
  }
  expect(MODELS_NOTE).toMatch(/estimados/)
})

test('impressora a partir do modelo: IA só liga com agente', () => {
  const m = findModel('bambu-p1s')!
  const p = printerFromModel(m, 'id-1', false)
  expect(p).toMatchObject({ id: 'id-1', name: 'Bambu Lab P1S', powerW: 140, purchaseCents: 600000, lifeHours: 6000, deleted: false })
  expect(p.ai?.enabled).toBe(false)
  expect(printerFromModel(m, 'id-2', true).ai?.enabled).toBe(true)
  expect(modelFields(m)).not.toHaveProperty('id')
  expect(findModel('nao-existe')).toBeUndefined()
})
