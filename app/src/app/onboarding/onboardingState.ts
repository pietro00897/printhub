import type { PrintHubDB } from '../../db/db'
import { repos } from '../../db/repo'
import { SEED_EPOCH, SEED_FILAMENTS, SEED_PRINTERS, SETTINGS_ID } from '../../db/seeds'
import { newId, nowIso } from '../../domain/ids'
import { pricePerKgCents } from '../../domain/money'
import { DEFAULT_PRINTER_AI, type Filament, type PrinterProfile } from '../../domain/types'
import { rememberQuoteDefaults } from '../../quote/lastDefaults'
import { FIRST_SYNC_KEY } from '../firstSync'

const SEED_PRINTER_ID = SEED_PRINTERS[0].id
const SEED_FILAMENT_ID = SEED_FILAMENTS[0].id

const isSeedUntouched = (r: { id: string; updatedAt: string }) => r.id.startsWith('seed-') && r.updatedAt === SEED_EPOCH

/**
 * A configuração inicial aparece sozinha só para conta nova neste sentido:
 * - o aparelho já sincronizou com a nuvem ao menos uma vez (senão não sabemos o que a conta tem);
 * - as configurações nunca foram gravadas (ainda são as de exemplo) e não marcam o assistente como visto;
 * - só há a impressora de exemplo, intocada, e nenhum orçamento, projeto ou rolo.
 * Quem já usava o app antes do assistente cai fora por qualquer um desses dados.
 */
export async function shouldOfferOnboarding(db: PrintHubDB): Promise<boolean> {
  if (!(await db.meta.get(FIRST_SYNC_KEY))) return false
  const s = await db.settings.get(SETTINGS_ID)
  if (!s || s.deleted || s.onboardingDoneAt || s.updatedAt !== SEED_EPOCH) return false
  if ((await db.quotes.count()) > 0 || (await db.projects.count()) > 0 || (await db.spools.count()) > 0) return false
  const printers = await db.printers.toArray()
  return printers.every(isSeedUntouched)
}

/** Marca o assistente como concluído ou pulado. Vai nas configurações, que sincronizam: vale em todo aparelho da conta. */
export async function markOnboardingDone(db: PrintHubDB): Promise<void> {
  await repos(db).settings.update(SETTINGS_ID, (cur) => ({ ...cur, onboardingDoneAt: nowIso() }))
}

export async function saveHeaderName(db: PrintHubDB, name: string): Promise<void> {
  const headerName = name.trim()
  if (!headerName) return
  await repos(db).settings.update(SETTINGS_ID, (cur) => (cur.headerName === headerName ? cur : { ...cur, headerName }))
}

export async function saveEnergy(db: PrintHubDB, energyCentsPerKwh: number): Promise<void> {
  await repos(db).settings.update(SETTINGS_ID, (cur) => (cur.energyCentsPerKwh === energyCentsPerKwh ? cur : { ...cur, energyCentsPerKwh }))
}

/**
 * Impressora que o passo "Qual a sua impressora?" edita: a de exemplo, se ainda existe; senão a única
 * cadastrada. Com várias (refazendo a configuração), nenhuma: o passo cadastra uma nova.
 */
export function onboardingPrinterTarget(printers: PrinterProfile[]): PrinterProfile | undefined {
  return printers.find((p) => p.id === SEED_PRINTER_ID) ?? (printers.length === 1 ? printers[0] : undefined)
}

export interface PrinterChoice {
  name: string
  powerW: number
  purchaseCents: number
  lifeHours: number
  maintenanceCentsPerHour: number
  gramsPerHour?: number
}

/**
 * Troca a impressora de exemplo pela escolhida (mesmo id: rascunhos que já usam ela continuam valendo).
 * `targetId`: a que este assistente já gravou antes (voltar e trocar de modelo não cria outra).
 * A escolhida vira a padrão do orçamento novo, mesmo fechando o app.
 */
export async function savePrinterChoice(db: PrintHubDB, choice: PrinterChoice, hasAgent: boolean, targetId?: string): Promise<PrinterProfile> {
  const r = repos(db).printers
  const list = await r.list()
  const target = (targetId && list.find((p) => p.id === targetId)) || onboardingPrinterTarget(list)
  const fields = { ...choice, name: choice.name.trim() || 'Minha impressora' }
  const saved = target
    ? await r.save({ ...target, ...fields })
    : await r.save({ id: newId(), ...fields, ai: { ...DEFAULT_PRINTER_AI, enabled: hasAgent }, updatedAt: '', deleted: false })
  rememberQuoteDefaults({ printerId: saved.id })
  return saved
}

/** Grava quanto a pessoa pagou na impressora (o resto do cadastro fica como está). */
export async function savePrinterPaid(db: PrintHubDB, printerId: string, purchaseCents: number): Promise<void> {
  const r = repos(db).printers
  const p = (await r.list()).find((x) => x.id === printerId)
  if (!p || p.purchaseCents === purchaseCents) return
  await r.save({ ...p, purchaseCents })
}

/** Filamento do passo "Quanto você paga no kg": o de exemplo, se existe; senão o único ativo. */
export function onboardingFilamentTarget(filaments: Filament[]): Filament | undefined {
  const active = filaments.filter((f) => !f.archived)
  return active.find((f) => f.id === SEED_FILAMENT_ID) ?? (active.length === 1 ? active[0] : undefined)
}

export const filamentKgCents = (f: Filament) => Math.round(pricePerKgCents(f.pricePaidCents, f.spoolWeightG))

/** Grava o preço por kg no filamento, mantendo o peso do rolo cadastrado. */
export async function saveFilamentKg(db: PrintHubDB, kgCents: number): Promise<void> {
  const r = repos(db).filaments
  const target = onboardingFilamentTarget(await r.list())
  if (!target) return
  const weight = target.spoolWeightG > 0 ? target.spoolWeightG : 1000
  const pricePaidCents = Math.round((kgCents * weight) / 1000)
  if (pricePaidCents === target.pricePaidCents) return
  await r.save({ ...target, pricePaidCents, spoolWeightG: weight })
}
