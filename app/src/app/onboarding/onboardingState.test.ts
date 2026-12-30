import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../../db/db'
import { repos } from '../../db/repo'
import { SEED_EPOCH, SETTINGS_ID, ensureSeeds } from '../../db/seeds'
import { FIRST_SYNC_KEY } from '../firstSync'
import {
  markOnboardingDone,
  onboardingPrinterTarget,
  saveEnergy,
  saveFilamentKg,
  saveHeaderName,
  savePrinterChoice,
  shouldOfferOnboarding,
} from './onboardingState'

let db: PrintHubDB
beforeEach(async () => {
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
  await ensureSeeds(db)
  await db.meta.put({ key: FIRST_SYNC_KEY, value: '2026-12-28T10:00:00.000Z' })
})

test('conta nova (só exemplos, já sincronizou) recebe a configuração inicial', async () => {
  expect(await shouldOfferOnboarding(db)).toBe(true)
})

test('antes da primeira sincronização não oferece (a nuvem pode ter os dados de verdade)', async () => {
  await db.meta.delete(FIRST_SYNC_KEY)
  expect(await shouldOfferOnboarding(db)).toBe(false)
})

test('não oferece para quem já usa: orçamento, impressora própria, configurações gravadas ou assistente visto', async () => {
  const fresh = async () => {
    const d = new PrintHubDB(`test-${crypto.randomUUID()}`)
    await ensureSeeds(d)
    await d.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
    return d
  }
  const a = await fresh()
  await a.quotes.put({ id: 'q', updatedAt: SEED_EPOCH, deleted: false, dirty: 0 } as never)
  expect(await shouldOfferOnboarding(a)).toBe(false)

  const b = await fresh()
  await b.printers.put({ id: 'minha', name: 'Minha', powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '2026-01-01T00:00:00.000Z', deleted: false, dirty: 0 })
  expect(await shouldOfferOnboarding(b)).toBe(false)

  const c = await fresh()
  await repos(c).settings.update(SETTINGS_ID, (s) => ({ ...s, marginPct: 80 }))
  expect(await shouldOfferOnboarding(c)).toBe(false)

  const d = await fresh()
  await markOnboardingDone(d)
  expect((await d.settings.get(SETTINGS_ID))?.onboardingDoneAt).toBeTruthy()
  expect((await d.settings.get(SETTINGS_ID))?.dirty).toBe(1) // sobe para a conta: vale nos outros aparelhos
  expect(await shouldOfferOnboarding(d)).toBe(false)
})

test('nome no orçamento: em branco não troca o padrão', async () => {
  await saveHeaderName(db, '   ')
  expect((await db.settings.get(SETTINGS_ID))?.headerName).toBe('PrintHub 3D')
  await saveHeaderName(db, '  Ateliê da Ana ')
  expect((await db.settings.get(SETTINGS_ID))?.headerName).toBe('Ateliê da Ana')
})

test('impressora escolhida entra no lugar da de exemplo (mesmo id), sem duplicar', async () => {
  await savePrinterChoice(db, { name: 'Bambu Lab P1S', powerW: 140, purchaseCents: 550000, lifeHours: 6000, maintenanceCentsPerHour: 30 }, false)
  const list = await repos(db).printers.list()
  expect(list).toHaveLength(1)
  expect(list[0]).toMatchObject({ id: 'seed-printer-exemplo', name: 'Bambu Lab P1S', powerW: 140, purchaseCents: 550000 })
})

test('com várias impressoras (refazendo), cadastra uma nova em vez de trocar alguma', async () => {
  const r = repos(db).printers
  await r.save({ id: 'outra', name: 'Outra', powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false })
  await r.remove('seed-printer-exemplo')
  await r.save({ id: 'mais', name: 'Mais', powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, updatedAt: '', deleted: false })
  expect(onboardingPrinterTarget(await r.list())).toBeUndefined()
  await savePrinterChoice(db, { name: '  ', powerW: 100, purchaseCents: 100000, lifeHours: 5000, maintenanceCentsPerHour: 20 }, true)
  const nova = (await r.list()).find((p) => p.name === 'Minha impressora')!
  expect(nova.ai?.enabled).toBe(true)
  expect(await r.list()).toHaveLength(3)
})

test('preço do kg vira o preço do rolo cadastrado; kWh vai nas configurações', async () => {
  await saveFilamentKg(db, 12990)
  const f = await repos(db).filaments.get('seed-filament-pla')
  expect(f).toMatchObject({ pricePaidCents: 12990, spoolWeightG: 1000 })
  await saveEnergy(db, 105)
  expect((await db.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(105)
})
