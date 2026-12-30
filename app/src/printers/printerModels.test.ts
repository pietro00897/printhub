import { expect, test } from 'vitest'
import { BRANDS, MODELS_NOTE, PRINTER_MODELS, findModel, modelDetails, modelFields, modelSummary, printerFromModel, searchModels } from './printerModels'

test('lista ampla das marcas mais usadas, com ids únicos e sem nome repetido', () => {
  expect(PRINTER_MODELS.length).toBeGreaterThanOrEqual(60)
  for (const b of ['Bambu Lab', 'Creality', 'Elegoo', 'Anycubic', 'Flashforge', 'Prusa', 'Sovol', 'QIDI', 'Artillery']) expect(BRANDS).toContain(b)
  expect(BRANDS[0]).toBe('Bambu Lab')
  const names = PRINTER_MODELS.map((m) => m.name)
  for (const n of ['Bambu Lab A1 Mini', 'Bambu Lab P1S', 'Creality Ender 3 V3 SE', 'Creality K1C', 'Elegoo Neptune 4 Pro', 'Flashforge AD5X', 'Anycubic Kobra 3', 'Prusa MK4S']) {
    expect(names).toContain(n)
  }
  expect(new Set(PRINTER_MODELS.map((m) => m.id)).size).toBe(PRINTER_MODELS.length)
  expect(new Set(names).size).toBe(names.length)
})

test('ids antigos continuam existindo (cadastros e testes que já usam)', () => {
  for (const id of ['bambu-a1-mini', 'bambu-a1', 'bambu-p1s', 'bambu-x1c', 'creality-ender3-v3-se', 'creality-ender3-v3-ke', 'creality-k1', 'creality-k1c',
    'elegoo-neptune4', 'elegoo-neptune4-pro', 'flashforge-ad5m', 'flashforge-ad5x', 'prusa-mk4', 'anycubic-kobra2', 'anycubic-kobra3']) {
    expect(findModel(id)).toBeDefined()
  }
})

test('valores em faixas plausíveis e origem da potência sempre dita', () => {
  for (const m of PRINTER_MODELS) {
    expect(m.powerW).toBeGreaterThanOrEqual(60)
    expect(m.powerW).toBeLessThanOrEqual(400)
    expect(['fabricante', 'medicao', 'estimativa']).toContain(m.powerFrom)
    if (m.ratedPowerW) expect(m.ratedPowerW).toBeGreaterThanOrEqual(m.powerW)
    expect(m.purchaseCents).toBeGreaterThanOrEqual(100000)
    expect(m.purchaseCents).toBeLessThanOrEqual(3000000)
    expect(Number.isInteger(m.purchaseCents)).toBe(true)
    expect(m.lifeHours).toBeGreaterThanOrEqual(3000)
    expect(m.gramsPerHour).toBeGreaterThanOrEqual(5)
    expect(m.gramsPerHour).toBeLessThanOrEqual(30)
    if (m.buildMm) for (const d of m.buildMm) expect(d).toBeGreaterThanOrEqual(100)
    if (m.source) expect(m.source).toMatch(/^https:\/\//)
    expect(m.name.startsWith(m.brand)).toBe(true)
  }
  expect(MODELS_NOTE).toMatch(/estimados/)
})

test('número publicado pelo fabricante é o do fabricante', () => {
  expect(findModel('bambu-a1-mini')).toMatchObject({ powerW: 80, powerFrom: 'fabricante', buildMm: [180, 180, 180] })
  expect(findModel('prusa-mk4s')).toMatchObject({ powerW: 80, powerFrom: 'fabricante' })
  expect(findModel('qidi-plus5')).toMatchObject({ powerW: 190, powerFrom: 'fabricante' })
})

test('busca ignora acento, maiúscula, espaço e hífen', () => {
  const ids = (q: string) => searchModels(q).map((m) => m.id)
  expect(ids('ender3 v3 se')).toEqual(['creality-ender3-v3-se'])
  expect(ids('Ender-3 S1')).toEqual(['creality-ender3-s1', 'creality-ender3-s1-pro'])
  expect(ids('a1 mini')).toEqual(['bambu-a1-mini'])
  expect(ids('A1M')).toEqual(['bambu-a1-mini'])
  expect(ids('k1c')).toEqual(['creality-k1c'])
  expect(ids('')).toHaveLength(PRINTER_MODELS.length)
  expect(ids('xyz123')).toEqual([])
})

test('resumo e detalhes dizem o que é estimativa', () => {
  expect(modelSummary(findModel('bambu-p1s')!)).toBe('256×256×256 mm · fechada')
  expect(modelSummary(findModel('creality-ender3-v2')!)).toMatch(/fora de linha/)
  expect(modelDetails(findModel('bambu-a1-mini')!)).toBe('Consumo médio de 80 W (dado do fabricante), até 500 mm/s.')
  expect(modelDetails(findModel('creality-k1c')!)).toMatch(/\(estimativa\)/)
  expect(modelDetails(findModel('bambu-p2s')!)).toMatch(/127 V/)
})

test('impressora a partir do modelo: IA só liga com agente e já vem com a velocidade em g/h', () => {
  const m = findModel('bambu-p1s')!
  const p = printerFromModel(m, 'id-1', false)
  expect(p).toMatchObject({ id: 'id-1', name: 'Bambu Lab P1S', powerW: 105, purchaseCents: 500000, lifeHours: 6000, gramsPerHour: 20, deleted: false })
  expect(p.ai?.enabled).toBe(false)
  expect(printerFromModel(m, 'id-2', true).ai?.enabled).toBe(true)
  expect(modelFields(m)).not.toHaveProperty('id')
  expect(findModel('nao-existe')).toBeUndefined()
})
