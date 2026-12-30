import { DEFAULT_PRINTER_AI, type PrinterProfile } from '../domain/types'

/**
 * Modelos comuns no Brasil com valores típicos, para preencher o cadastro sem pesquisar.
 * São estimativas conservadoras (potência média medida na tomada durante a impressão, preço pago
 * comum no Brasil e vida útil até a impressora se pagar): cada pessoa ajusta depois em Config.
 * Lista local: não depende de internet.
 */
export interface PrinterModel {
  id: string
  brand: string
  name: string
  /** Potência média durante a impressão, em W (não a da fonte). */
  powerW: number
  /** Preço pago típico no Brasil, em centavos. */
  purchaseCents: number
  lifeHours: number
  maintenanceCentsPerHour: number
}

export const MODELS_NOTE = 'Valores típicos estimados. Ajuste com o que você pagou e a potência da sua.'

export const PRINTER_MODELS: PrinterModel[] = [
  { id: 'bambu-a1-mini', brand: 'Bambu Lab', name: 'Bambu Lab A1 Mini', powerW: 80, purchaseCents: 200000, lifeHours: 5000, maintenanceCentsPerHour: 20 },
  { id: 'bambu-a1', brand: 'Bambu Lab', name: 'Bambu Lab A1', powerW: 110, purchaseCents: 350000, lifeHours: 5000, maintenanceCentsPerHour: 20 },
  { id: 'bambu-p1s', brand: 'Bambu Lab', name: 'Bambu Lab P1S', powerW: 140, purchaseCents: 600000, lifeHours: 6000, maintenanceCentsPerHour: 30 },
  { id: 'bambu-x1c', brand: 'Bambu Lab', name: 'Bambu Lab X1 Carbon', powerW: 160, purchaseCents: 1000000, lifeHours: 6000, maintenanceCentsPerHour: 30 },
  { id: 'creality-ender3-v3-se', brand: 'Creality', name: 'Creality Ender 3 V3 SE', powerW: 110, purchaseCents: 140000, lifeHours: 4000, maintenanceCentsPerHour: 20 },
  { id: 'creality-ender3-v3-ke', brand: 'Creality', name: 'Creality Ender 3 V3 KE', powerW: 120, purchaseCents: 190000, lifeHours: 4000, maintenanceCentsPerHour: 20 },
  { id: 'creality-k1', brand: 'Creality', name: 'Creality K1', powerW: 150, purchaseCents: 300000, lifeHours: 5000, maintenanceCentsPerHour: 20 },
  { id: 'creality-k1c', brand: 'Creality', name: 'Creality K1C', powerW: 150, purchaseCents: 350000, lifeHours: 5000, maintenanceCentsPerHour: 20 },
  { id: 'elegoo-neptune4', brand: 'Elegoo', name: 'Elegoo Neptune 4', powerW: 130, purchaseCents: 170000, lifeHours: 4000, maintenanceCentsPerHour: 20 },
  { id: 'elegoo-neptune4-pro', brand: 'Elegoo', name: 'Elegoo Neptune 4 Pro', powerW: 140, purchaseCents: 200000, lifeHours: 4000, maintenanceCentsPerHour: 20 },
  { id: 'flashforge-ad5m', brand: 'Flashforge', name: 'Flashforge Adventurer 5M', powerW: 110, purchaseCents: 250000, lifeHours: 5000, maintenanceCentsPerHour: 20 },
  { id: 'flashforge-ad5x', brand: 'Flashforge', name: 'Flashforge AD5X', powerW: 120, purchaseCents: 320000, lifeHours: 5000, maintenanceCentsPerHour: 20 },
  { id: 'prusa-mk4', brand: 'Prusa', name: 'Prusa MK4', powerW: 90, purchaseCents: 700000, lifeHours: 8000, maintenanceCentsPerHour: 20 },
  { id: 'anycubic-kobra2', brand: 'Anycubic', name: 'Anycubic Kobra 2', powerW: 120, purchaseCents: 140000, lifeHours: 4000, maintenanceCentsPerHour: 20 },
  { id: 'anycubic-kobra3', brand: 'Anycubic', name: 'Anycubic Kobra 3', powerW: 130, purchaseCents: 250000, lifeHours: 4000, maintenanceCentsPerHour: 20 },
]

export const findModel = (id: string): PrinterModel | undefined => PRINTER_MODELS.find((m) => m.id === id)

/** Campos do cadastro que o modelo preenche (o resto da impressora fica como está). */
export function modelFields(m: PrinterModel): Pick<PrinterProfile, 'name' | 'powerW' | 'purchaseCents' | 'lifeHours' | 'maintenanceCentsPerHour'> {
  return { name: m.name, powerW: m.powerW, purchaseCents: m.purchaseCents, lifeHours: m.lifeHours, maintenanceCentsPerHour: m.maintenanceCentsPerHour }
}

/** Impressora nova a partir de um modelo. Sem agente na conta, a IA de falhas vem desligada (só funciona com ele). */
export function printerFromModel(m: PrinterModel, id: string, hasAgent: boolean): PrinterProfile {
  return { id, ...modelFields(m), ai: { ...DEFAULT_PRINTER_AI, enabled: hasAgent }, updatedAt: '', deleted: false }
}
