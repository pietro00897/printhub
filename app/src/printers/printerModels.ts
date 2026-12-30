import { DEFAULT_PRINTER_AI, type PrinterProfile } from '../domain/types'

/**
 * Modelos de impressora para escolher em vez de configurar: quem usa o app só escolhe a sua e orça.
 *
 * De onde vem cada número (pesquisa de dez/2026, fonte principal em `source`):
 * - `buildMm`, `maxSpeedMms`, `ratedPowerW`: do fabricante (site, ficha técnica ou manual). Velocidade
 *   é a anunciada; em alguns modelos é a de deslocamento, não a de impressão (ver `note`).
 * - `powerW` (o que entra na conta de energia): média durante a impressão de PLA.
 *   `powerFrom` diz a origem: 'fabricante' (Bambu Lab, Prusa e QIDI publicam), 'medicao' (teste
 *   independente com medidor na tomada) ou 'estimativa' (pela classe da máquina, ver abaixo).
 * - `purchaseCents`: SEMPRE estimativa do preço típico no Brasil (loja brasileira quando achada; senão
 *   o preço em dólar do fabricante × ~8,5, a relação que as lojas daqui mostram). A pessoa ajusta.
 * - `lifeHours`, `maintenanceCentsPerHour`, `gramsPerHour`: estimativas pela classe da máquina.
 *
 * Estimativa de potência média (PLA) quando não há número publicado nem medido:
 * mesa até ~250 mm: 110 a 150 W; mesa 300 a 350 mm: 160 a 220 W; mesa 400 mm ou mais: 250 a 350 W.
 * Referências medidas: Bambu A1 95 W, Prusa MK4S 80 W, Neptune 4 175 W, Kobra 3 180 W, Kobra S1 250 W.
 *
 * Lista local: funciona sem internet.
 */
export type PowerFrom = 'fabricante' | 'medicao' | 'estimativa'

export interface PrinterModel {
  id: string
  brand: string
  name: string
  /** Potência média durante a impressão, em W (não a da fonte). */
  powerW: number
  powerFrom: PowerFrom
  /** Potência máxima/nominal declarada pelo fabricante, em W. */
  ratedPowerW?: number
  /** Volume de impressão X × Y × Z, em mm. */
  buildMm?: [number, number, number]
  /** Velocidade máxima anunciada, em mm/s. */
  maxSpeedMms?: number
  enclosed?: boolean
  /** Fora de linha (o fabricante não vende mais), mas ainda muito usada. */
  discontinued?: boolean
  /** Preço típico no Brasil, em centavos (sempre estimativa). */
  purchaseCents: number
  lifeHours: number
  maintenanceCentsPerHour: number
  /** Média de g/h para estimar o tempo de .stl/.obj (estimativa). */
  gramsPerHour: number
  /** Observação curta mostrada junto (ex.: potência que muda com a tensão). */
  note?: string
  /** Outros nomes para a busca (ex.: "a1m"). */
  aliases?: string[]
  /** Página principal de onde vieram os dados do fabricante. */
  source?: string
}

export const MODELS_NOTE = 'Valores típicos estimados. Ajuste com o que você pagou e a potência da sua.'

/** Ordem das marcas na lista: das mais vendidas no Brasil para as menos. */
export const BRAND_ORDER = ['Bambu Lab', 'Creality', 'Elegoo', 'Anycubic', 'Flashforge', 'Prusa', 'Sovol', 'QIDI', 'Artillery', 'GTMax3D', 'Sethi3D']

const R = (reais: number) => Math.round(reais * 100)

type Base = Omit<PrinterModel, 'brand' | 'lifeHours' | 'maintenanceCentsPerHour'> & Partial<Pick<PrinterModel, 'lifeHours' | 'maintenanceCentsPerHour'>>
const brand = (b: string, life: number, maint: number, list: Base[]): PrinterModel[] =>
  list.map((m) => ({ lifeHours: life, maintenanceCentsPerHour: maint, ...m, brand: b }))

const BAMBU_POWER = 'https://wiki.bambulab.com/en/general/power-consumption'
const DESL = 'A velocidade anunciada é a de deslocamento; imprime até uns 300 mm/s.'

export const PRINTER_MODELS: PrinterModel[] = [
  ...brand('Bambu Lab', 5000, 20, [
    { id: 'bambu-a1-mini', name: 'Bambu Lab A1 Mini', powerW: 80, powerFrom: 'fabricante', ratedPowerW: 150, buildMm: [180, 180, 180], maxSpeedMms: 500, purchaseCents: R(2100), gramsPerHour: 15, aliases: ['a1m', 'a1mini'], source: BAMBU_POWER },
    { id: 'bambu-a1', name: 'Bambu Lab A1', powerW: 95, powerFrom: 'fabricante', ratedPowerW: 1300, buildMm: [256, 256, 256], maxSpeedMms: 500, purchaseCents: R(2900), gramsPerHour: 15, source: BAMBU_POWER },
    { id: 'bambu-p1s', name: 'Bambu Lab P1S', powerW: 105, powerFrom: 'fabricante', ratedPowerW: 1000, buildMm: [256, 256, 256], maxSpeedMms: 500, enclosed: true, purchaseCents: R(5000), lifeHours: 6000, maintenanceCentsPerHour: 30, gramsPerHour: 20, source: BAMBU_POWER },
    { id: 'bambu-p2s', name: 'Bambu Lab P2S', powerW: 200, powerFrom: 'fabricante', ratedPowerW: 1200, buildMm: [256, 256, 256], maxSpeedMms: 600, enclosed: true, purchaseCents: R(6500), lifeHours: 6000, maintenanceCentsPerHour: 30, gramsPerHour: 20, note: 'A Bambu informa 200 W em 220 V e 100 W em 127 V.', source: 'https://wiki.bambulab.com/en/p2s/manual/p2s-faq' },
    { id: 'bambu-a2l', name: 'Bambu Lab A2L', powerW: 150, powerFrom: 'estimativa', buildMm: [330, 320, 325], maxSpeedMms: 500, purchaseCents: R(4400), gramsPerHour: 15, source: 'https://blog.bambulab.com/bambu-lab-a2l-creative-playground-extra-large' },
    { id: 'bambu-x2d', name: 'Bambu Lab X2D', powerW: 180, powerFrom: 'estimativa', ratedPowerW: 1600, buildMm: [256, 256, 260], maxSpeedMms: 1000, enclosed: true, purchaseCents: R(10800), lifeHours: 6000, maintenanceCentsPerHour: 30, gramsPerHour: 20 },
    { id: 'bambu-h2s', name: 'Bambu Lab H2S', powerW: 170, powerFrom: 'estimativa', ratedPowerW: 1800, buildMm: [340, 320, 340], maxSpeedMms: 1000, enclosed: true, purchaseCents: R(14000), lifeHours: 6000, maintenanceCentsPerHour: 30, gramsPerHour: 22, note: 'A Bambu informa 160 W com PETG; com PLA não informa.', source: 'https://wiki.bambulab.com/en/h2/manual/h2s-faq' },
    { id: 'bambu-h2d', name: 'Bambu Lab H2D', powerW: 197, powerFrom: 'fabricante', ratedPowerW: 2200, buildMm: [325, 320, 325], maxSpeedMms: 1000, enclosed: true, purchaseCents: R(18000), lifeHours: 6000, maintenanceCentsPerHour: 30, gramsPerHour: 22, source: BAMBU_POWER },
    { id: 'bambu-h2c', name: 'Bambu Lab H2C', powerW: 200, powerFrom: 'estimativa', buildMm: [305, 320, 325], enclosed: true, purchaseCents: R(24000), lifeHours: 6000, maintenanceCentsPerHour: 40, gramsPerHour: 22 },
    { id: 'bambu-x1c', name: 'Bambu Lab X1 Carbon', powerW: 105, powerFrom: 'fabricante', ratedPowerW: 1000, buildMm: [256, 256, 256], maxSpeedMms: 500, enclosed: true, discontinued: true, purchaseCents: R(10000), lifeHours: 6000, maintenanceCentsPerHour: 30, gramsPerHour: 20, aliases: ['x1c'], source: BAMBU_POWER },
    { id: 'bambu-p1p', name: 'Bambu Lab P1P', powerW: 110, powerFrom: 'fabricante', ratedPowerW: 1000, buildMm: [256, 256, 256], maxSpeedMms: 500, discontinued: true, purchaseCents: R(4000), lifeHours: 6000, maintenanceCentsPerHour: 30, gramsPerHour: 20, source: BAMBU_POWER },
  ]),
  ...brand('Creality', 4000, 20, [
    { id: 'creality-ender3-v3-se', name: 'Creality Ender 3 V3 SE', powerW: 110, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 250], maxSpeedMms: 250, purchaseCents: R(1700), gramsPerHour: 15, source: 'https://store.creality.com/blogs/all/ender-3-v3-vs-v3-se-vs-v3-ke' },
    { id: 'creality-ender3-v3-ke', name: 'Creality Ender 3 V3 KE', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 240], maxSpeedMms: 500, purchaseCents: R(2300), gramsPerHour: 15, source: 'https://store.creality.com/blogs/all/ender-3-v3-vs-v3-se-vs-v3-ke' },
    { id: 'creality-ender3-v3', name: 'Creality Ender 3 V3', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 250], maxSpeedMms: 600, purchaseCents: R(3300), gramsPerHour: 18, source: 'https://store.creality.com/blogs/all/ender-3-v3-vs-v3-se-vs-v3-ke' },
    { id: 'creality-k1c', name: 'Creality K1C', powerW: 150, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 250], maxSpeedMms: 600, enclosed: true, purchaseCents: R(4000), lifeHours: 5000, gramsPerHour: 18, source: 'https://www.creality.com/compare/compare-k1-flagship-series' },
    { id: 'creality-k1-max', name: 'Creality K1 Max', powerW: 200, powerFrom: 'estimativa', ratedPowerW: 1000, buildMm: [300, 300, 300], maxSpeedMms: 600, enclosed: true, purchaseCents: R(5000), lifeHours: 5000, gramsPerHour: 20, source: 'https://www.creality.com/compare/compare-k1-flagship-series' },
    { id: 'creality-k2', name: 'Creality K2', powerW: 150, powerFrom: 'estimativa', ratedPowerW: 1350, buildMm: [260, 260, 260], maxSpeedMms: 600, purchaseCents: R(3600), lifeHours: 5000, gramsPerHour: 20, source: 'https://www.creality.com/eu/resources/compare-k2-series' },
    { id: 'creality-k2-pro', name: 'Creality K2 Pro', powerW: 151, powerFrom: 'medicao', ratedPowerW: 1300, buildMm: [300, 300, 300], maxSpeedMms: 600, enclosed: true, purchaseCents: R(9000), lifeHours: 5000, gramsPerHour: 20, source: 'https://www.creality.com/eu/resources/compare-k2-series' },
    { id: 'creality-k2-plus', name: 'Creality K2 Plus', powerW: 200, powerFrom: 'estimativa', ratedPowerW: 1200, buildMm: [350, 350, 350], maxSpeedMms: 600, enclosed: true, purchaseCents: R(10300), lifeHours: 5000, maintenanceCentsPerHour: 30, gramsPerHour: 20, source: 'https://www.creality.com/eu/resources/compare-k2-series' },
    { id: 'creality-hi', name: 'Creality Hi', powerW: 166, powerFrom: 'medicao', ratedPowerW: 1150, buildMm: [260, 260, 300], maxSpeedMms: 500, purchaseCents: R(3200), gramsPerHour: 18, source: 'https://www.creality.com/products/creality-hi-combo' },
    { id: 'creality-sparkx-i7', name: 'Creality SparkX i7', powerW: 130, powerFrom: 'estimativa', ratedPowerW: 700, buildMm: [260, 260, 255], maxSpeedMms: 500, purchaseCents: R(2700), gramsPerHour: 18, source: 'https://www.creality.com/products/sparkx-i7' },
    { id: 'creality-k1', name: 'Creality K1', powerW: 150, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 250], maxSpeedMms: 600, enclosed: true, discontinued: true, purchaseCents: R(3000), lifeHours: 5000, gramsPerHour: 18 },
    { id: 'creality-ender3-v2', name: 'Creality Ender 3 V2', powerW: 110, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 250], maxSpeedMms: 100, discontinued: true, purchaseCents: R(1200), gramsPerHour: 10, source: 'https://store.creality.com/ca/blogs/all/ender-series-3d-printers-parameter-comparison' },
    { id: 'creality-ender3-s1', name: 'Creality Ender 3 S1', powerW: 110, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 270], maxSpeedMms: 150, discontinued: true, purchaseCents: R(1500), gramsPerHour: 10, source: 'https://store.creality.com/ca/blogs/all/ender-series-3d-printers-parameter-comparison' },
    { id: 'creality-ender3-s1-pro', name: 'Creality Ender 3 S1 Pro', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 270], maxSpeedMms: 150, discontinued: true, purchaseCents: R(1800), gramsPerHour: 10, source: 'https://store.creality.com/ca/blogs/all/ender-series-3d-printers-parameter-comparison' },
    { id: 'creality-ender5-s1', name: 'Creality Ender 5 S1', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 280], maxSpeedMms: 250, discontinued: true, purchaseCents: R(2500), gramsPerHour: 15, source: 'https://store.creality.com/ca/blogs/all/ender-series-3d-printers-parameter-comparison' },
  ]),
  ...brand('Elegoo', 4000, 20, [
    { id: 'elegoo-centauri-carbon', name: 'Elegoo Centauri Carbon', powerW: 135, powerFrom: 'medicao', buildMm: [256, 256, 256], maxSpeedMms: 500, enclosed: true, purchaseCents: R(3400), lifeHours: 5000, gramsPerHour: 18, source: 'https://www.elegoo.com/en-gb/pages/elegoo-centauri-carbon' },
    { id: 'elegoo-centauri-carbon-2', name: 'Elegoo Centauri Carbon 2', powerW: 135, powerFrom: 'estimativa', buildMm: [256, 256, 256], maxSpeedMms: 500, enclosed: true, purchaseCents: R(3500), lifeHours: 5000, gramsPerHour: 18, source: 'https://global.elegoo.com/products/centauri-carbon-2' },
    { id: 'elegoo-neptune4', name: 'Elegoo Neptune 4', powerW: 175, powerFrom: 'medicao', buildMm: [225, 225, 265], maxSpeedMms: 500, purchaseCents: R(2100), gramsPerHour: 15, source: 'https://www.elegoo.com/en-gb/collections/all/products/neptune-4-fdm-3d-printer-2' },
    { id: 'elegoo-neptune4-pro', name: 'Elegoo Neptune 4 Pro', powerW: 170, powerFrom: 'estimativa', buildMm: [225, 225, 265], maxSpeedMms: 500, purchaseCents: R(2000), gramsPerHour: 15, note: 'Estimada pela medição da Neptune 4 (mesma base).', source: 'https://www.elegoo.com/en-gb/products/elegoo-neptune-4-pro-fdm-3d-printer' },
    { id: 'elegoo-neptune4-plus', name: 'Elegoo Neptune 4 Plus', powerW: 220, powerFrom: 'estimativa', buildMm: [320, 320, 385], maxSpeedMms: 500, purchaseCents: R(2500), gramsPerHour: 15, source: 'https://us.elegoo.com/products/neptune-4-plus-fdm-3d-printer' },
    { id: 'elegoo-neptune4-max', name: 'Elegoo Neptune 4 Max', powerW: 280, powerFrom: 'estimativa', buildMm: [420, 420, 480], maxSpeedMms: 500, purchaseCents: R(3100), gramsPerHour: 15, source: 'https://us.elegoo.com/products/neptune-4-max-fdm-3d-printer' },
    { id: 'elegoo-neptune3-pro', name: 'Elegoo Neptune 3 Pro', powerW: 120, powerFrom: 'estimativa', buildMm: [225, 225, 280], purchaseCents: R(1400), gramsPerHour: 10, source: 'https://us.elegoo.com/products/elegoo-neptune-3-pro-fdm-3d-printer-225x225x280mm' },
  ]),
  ...brand('Anycubic', 4000, 20, [
    { id: 'anycubic-kobra-x', name: 'Anycubic Kobra X', powerW: 150, powerFrom: 'estimativa', buildMm: [260, 260, 260], maxSpeedMms: 600, purchaseCents: R(3100), gramsPerHour: 18, source: 'https://store.anycubic.com/products/kobra-x' },
    { id: 'anycubic-kobra-s1', name: 'Anycubic Kobra S1', powerW: 250, powerFrom: 'medicao', buildMm: [250, 250, 250], maxSpeedMms: 600, enclosed: true, purchaseCents: R(3600), lifeHours: 5000, gramsPerHour: 18, source: 'https://store.anycubic.com/products/kobra-s1' },
    { id: 'anycubic-kobra-s1-max', name: 'Anycubic Kobra S1 Max', powerW: 300, powerFrom: 'estimativa', ratedPowerW: 2200, buildMm: [350, 350, 350], maxSpeedMms: 600, enclosed: true, purchaseCents: R(6000), lifeHours: 5000, gramsPerHour: 20, source: 'https://store.anycubic.com/products/kobra-s1-max' },
    { id: 'anycubic-kobra3', name: 'Anycubic Kobra 3', powerW: 180, powerFrom: 'medicao', buildMm: [250, 250, 260], maxSpeedMms: 600, purchaseCents: R(2500), gramsPerHour: 15, note: 'Medida na Kobra 3 V2 Combo.', source: 'https://eu.anycubic3d.com/products/kobra-3' },
    { id: 'anycubic-kobra3-max', name: 'Anycubic Kobra 3 Max', powerW: 250, powerFrom: 'estimativa', buildMm: [420, 420, 500], maxSpeedMms: 600, purchaseCents: R(4700), gramsPerHour: 15, source: 'https://store.anycubic.com/products/kobra-3-max' },
    { id: 'anycubic-kobra2', name: 'Anycubic Kobra 2', powerW: 120, powerFrom: 'estimativa', discontinued: true, purchaseCents: R(1400), gramsPerHour: 15 },
    { id: 'anycubic-kobra2-neo', name: 'Anycubic Kobra 2 Neo', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 400, buildMm: [220, 220, 250], maxSpeedMms: 250, discontinued: true, purchaseCents: R(1300), gramsPerHour: 12, source: 'https://store.anycubic.com/blogs/3d-printing-guides/anycubic-kobra-2-series-specs-and-features-comparison' },
    { id: 'anycubic-kobra2-pro', name: 'Anycubic Kobra 2 Pro', powerW: 130, powerFrom: 'estimativa', ratedPowerW: 400, buildMm: [220, 220, 250], maxSpeedMms: 500, discontinued: true, purchaseCents: R(1800), gramsPerHour: 15, source: 'https://store.anycubic.com/blogs/3d-printing-guides/anycubic-kobra-2-series-specs-and-features-comparison' },
    { id: 'anycubic-kobra2-max', name: 'Anycubic Kobra 2 Max', powerW: 250, powerFrom: 'estimativa', ratedPowerW: 500, buildMm: [420, 420, 500], maxSpeedMms: 500, discontinued: true, purchaseCents: R(3000), gramsPerHour: 15, source: 'https://store.anycubic.com/blogs/3d-printing-guides/anycubic-kobra-2-series-specs-and-features-comparison' },
  ]),
  ...brand('Flashforge', 5000, 20, [
    { id: 'flashforge-ad5x', name: 'Flashforge AD5X', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 650, buildMm: [220, 220, 220], maxSpeedMms: 600, purchaseCents: R(3500), gramsPerHour: 18, note: DESL, source: 'https://www.flashforge.com/products/flashforge-ad5x-3d-printer' },
    { id: 'flashforge-ad5m', name: 'Flashforge Adventurer 5M', powerW: 110, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 220], maxSpeedMms: 600, purchaseCents: R(2500), gramsPerHour: 18, note: DESL, aliases: ['ad5m'], source: 'https://www.flashforge.com/products/adventurer-5m-3d-printer' },
    { id: 'flashforge-ad5m-pro', name: 'Flashforge Adventurer 5M Pro', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 220], maxSpeedMms: 600, enclosed: true, purchaseCents: R(3000), gramsPerHour: 18, note: DESL, aliases: ['ad5m pro'], source: 'https://www.flashforge.com/products/adventurer-5m-pro-3d-printer' },
    { id: 'flashforge-creator5', name: 'Flashforge Creator 5', powerW: 150, powerFrom: 'estimativa', ratedPowerW: 700, buildMm: [256, 256, 256], maxSpeedMms: 600, purchaseCents: R(4300), gramsPerHour: 18, note: DESL, source: 'https://www.flashforge.com/products/flashforge-creator-5' },
    { id: 'flashforge-creator5-pro', name: 'Flashforge Creator 5 Pro', powerW: 170, powerFrom: 'estimativa', ratedPowerW: 1200, buildMm: [256, 256, 256], maxSpeedMms: 600, enclosed: true, purchaseCents: R(9700), gramsPerHour: 18, note: DESL, source: 'https://www.flashforge.com/products/flashforge-creator-5-pro' },
    { id: 'flashforge-adventurer4', name: 'Flashforge Adventurer 4', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 320, buildMm: [220, 200, 250], maxSpeedMms: 150, enclosed: true, purchaseCents: R(4500), lifeHours: 4000, gramsPerHour: 10 },
    { id: 'flashforge-adventurer3', name: 'Flashforge Adventurer 3', powerW: 70, powerFrom: 'estimativa', ratedPowerW: 150, buildMm: [150, 150, 150], maxSpeedMms: 100, enclosed: true, purchaseCents: R(2000), lifeHours: 4000, gramsPerHour: 8 },
  ]),
  ...brand('Prusa', 8000, 20, [
    { id: 'prusa-mk4s', name: 'Prusa MK4S', powerW: 80, powerFrom: 'fabricante', ratedPowerW: 240, buildMm: [250, 210, 220], purchaseCents: R(8200), gramsPerHour: 15, source: 'https://www.prusa3d.com/product/original-prusa-mk4s-3d-printer-8/' },
    { id: 'prusa-core-one', name: 'Prusa Core One', powerW: 90, powerFrom: 'fabricante', ratedPowerW: 240, buildMm: [250, 220, 270], enclosed: true, purchaseCents: R(10000), gramsPerHour: 18, source: 'https://www.prusa3d.com/product/prusa-core-one/' },
    { id: 'prusa-core-one-l', name: 'Prusa Core One L', powerW: 90, powerFrom: 'fabricante', buildMm: [300, 300, 330], maxSpeedMms: 500, enclosed: true, purchaseCents: R(15700), gramsPerHour: 18, source: 'https://www.prusa3d.com/product/prusa-core-one-l-2/' },
    { id: 'prusa-xl', name: 'Prusa XL (1 cabeça)', powerW: 200, powerFrom: 'estimativa', buildMm: [360, 360, 360], purchaseCents: R(18000), gramsPerHour: 18, note: 'A Prusa informa 235 W com PETG; com PLA não informa.', source: 'https://www.prusa3d.com/product/original-prusa-xl-assembled-single-toolhead-3d-printer/' },
    { id: 'prusa-mini-plus', name: 'Prusa MINI+', powerW: 70, powerFrom: 'estimativa', ratedPowerW: 150, buildMm: [180, 180, 180], purchaseCents: R(4300), gramsPerHour: 10, aliases: ['mini'], source: 'https://www.prusa3d.com/product/original-prusa-mini-semi-assembled-3d-printer-9/' },
    { id: 'prusa-mk4', name: 'Prusa MK4', powerW: 80, powerFrom: 'fabricante', ratedPowerW: 240, buildMm: [250, 210, 220], discontinued: true, purchaseCents: R(7000), gramsPerHour: 15, source: 'https://www.prusa3d.com/en/product/original-prusa-mk4-4/' },
    { id: 'prusa-mk3s-plus', name: 'Prusa MK3S+', powerW: 80, powerFrom: 'fabricante', ratedPowerW: 240, buildMm: [250, 210, 210], maxSpeedMms: 200, discontinued: true, purchaseCents: R(6000), gramsPerHour: 10, aliases: ['mk3'], source: 'https://help.prusa3d.com/article/faq-frequently-asked-questions_1932' },
  ]),
  ...brand('Sovol', 4000, 20, [
    { id: 'sovol-sv08', name: 'Sovol SV08', powerW: 200, powerFrom: 'estimativa', ratedPowerW: 1000, buildMm: [350, 350, 345], maxSpeedMms: 700, purchaseCents: R(4800), lifeHours: 5000, gramsPerHour: 20, source: 'https://sovol3d.com/products/sovol-sv08-3d-printer' },
    { id: 'sovol-sv08-max', name: 'Sovol SV08 Max', powerW: 350, powerFrom: 'estimativa', buildMm: [500, 500, 500], maxSpeedMms: 700, purchaseCents: R(9300), lifeHours: 5000, gramsPerHour: 20, source: 'https://www.sovol3d.com/products/sovol-sv08-max-3d-printer' },
    { id: 'sovol-sv07', name: 'Sovol SV07', powerW: 120, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [220, 220, 250], maxSpeedMms: 500, discontinued: true, purchaseCents: R(1800), gramsPerHour: 15 },
    { id: 'sovol-sv06', name: 'Sovol SV06', powerW: 110, powerFrom: 'estimativa', buildMm: [220, 220, 250], discontinued: true, purchaseCents: R(1500), gramsPerHour: 10 },
    { id: 'sovol-sv06-plus', name: 'Sovol SV06 Plus', powerW: 160, powerFrom: 'estimativa', ratedPowerW: 500, buildMm: [300, 300, 340], maxSpeedMms: 150, discontinued: true, purchaseCents: R(2200), gramsPerHour: 10 },
  ]),
  ...brand('QIDI', 5000, 20, [
    { id: 'qidi-q2', name: 'QIDI Q2', powerW: 150, powerFrom: 'estimativa', ratedPowerW: 630, buildMm: [270, 270, 256], maxSpeedMms: 600, enclosed: true, purchaseCents: R(5000), gramsPerHour: 20, source: 'https://qidi3d.com/pages/qidi-q2-techspecs' },
    { id: 'qidi-plus5', name: 'QIDI Plus5', powerW: 190, powerFrom: 'fabricante', ratedPowerW: 1200, buildMm: [320, 320, 300], maxSpeedMms: 600, enclosed: true, purchaseCents: R(6500), gramsPerHour: 20, source: 'https://ca.qidi3d.com/pages/qidi-plus5-techspecs' },
    { id: 'qidi-q1-pro', name: 'QIDI Q1 Pro', powerW: 150, powerFrom: 'estimativa', ratedPowerW: 650, buildMm: [245, 245, 240], maxSpeedMms: 600, enclosed: true, discontinued: true, purchaseCents: R(4200), gramsPerHour: 20, source: 'https://qidi3d.com/en-br/products/q1-pro-3d-printer' },
    { id: 'qidi-plus4', name: 'QIDI Plus4', powerW: 200, powerFrom: 'estimativa', ratedPowerW: 850, buildMm: [305, 305, 280], maxSpeedMms: 600, enclosed: true, discontinued: true, purchaseCents: R(6000), gramsPerHour: 20, source: 'https://qidi3d.com/en-br/pages/qidi-plus-4-techspecs' },
    { id: 'qidi-x-plus3', name: 'QIDI X-Plus 3', powerW: 180, powerFrom: 'estimativa', ratedPowerW: 800, buildMm: [280, 280, 270], maxSpeedMms: 500, enclosed: true, discontinued: true, purchaseCents: R(5000), gramsPerHour: 20, source: 'https://au.qidi3d.com/pages/product-comparison' },
    { id: 'qidi-x-max3', name: 'QIDI X-Max 3', powerW: 220, powerFrom: 'estimativa', ratedPowerW: 900, buildMm: [325, 325, 315], maxSpeedMms: 600, enclosed: true, discontinued: true, purchaseCents: R(7000), gramsPerHour: 20, source: 'https://qidi3d.com/collections/3d-printers/products/qidi-x-max-3' },
  ]),
  ...brand('Artillery', 4000, 20, [
    { id: 'artillery-sidewinder-x4-plus', name: 'Artillery Sidewinder X4 Plus', powerW: 180, powerFrom: 'estimativa', ratedPowerW: 450, buildMm: [300, 300, 400], maxSpeedMms: 500, purchaseCents: R(2500), gramsPerHour: 15, source: 'https://eu.artillery3d.com/products/sidewinder-x4-plus' },
    { id: 'artillery-m1-pro', name: 'Artillery M1 Pro', powerW: 150, powerFrom: 'estimativa', buildMm: [260, 260, 260], maxSpeedMms: 600, enclosed: true, purchaseCents: R(3500), gramsPerHour: 18, source: 'https://artillery3d.com/pages/m1' },
    { id: 'artillery-sidewinder-x2', name: 'Artillery Sidewinder X2', powerW: 160, powerFrom: 'estimativa', ratedPowerW: 350, buildMm: [300, 300, 400], maxSpeedMms: 150, purchaseCents: R(2200), gramsPerHour: 10 },
    { id: 'artillery-genius-pro', name: 'Artillery Genius Pro', powerW: 75, powerFrom: 'medicao', ratedPowerW: 350, buildMm: [220, 220, 250], purchaseCents: R(1500), gramsPerHour: 10 },
  ]),
  ...brand('GTMax3D', 6000, 20, [
    { id: 'gtmax3d-core-a3v3', name: 'GTMax3D Core A3v3', powerW: 200, powerFrom: 'estimativa', buildMm: [320, 320, 340], purchaseCents: R(8400), gramsPerHour: 15, source: 'https://www.gtmax3d.com.br/impressora-3d-pro-core-a3v3' },
    { id: 'gtmax3d-core-m4', name: 'GTMax3D Core M4', powerW: 300, powerFrom: 'estimativa', buildMm: [410, 410, 440], purchaseCents: R(10800), gramsPerHour: 15, source: 'https://www.gtmax3d.com.br/impressora-3d-pro-core-m4' },
  ]),
  ...brand('Sethi3D', 6000, 20, [
    { id: 'sethi3d-s3', name: 'Sethi3D S3', powerW: 150, powerFrom: 'estimativa', buildMm: [270, 270, 320], maxSpeedMms: 150, enclosed: true, discontinued: true, purchaseCents: R(5000), gramsPerHour: 10, source: 'https://www.sethi.com.br/blog/conheca-as-impressoras-fdm-da-sethi3d/' },
  ]),
]

export const findModel = (id: string): PrinterModel | undefined => PRINTER_MODELS.find((m) => m.id === id)

/** Marcas na ordem da lista (as que não estão em BRAND_ORDER vão para o fim). */
export const BRANDS: string[] = [...new Set([...BRAND_ORDER, ...PRINTER_MODELS.map((m) => m.brand)])].filter((b) => PRINTER_MODELS.some((m) => m.brand === b))

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const compact = (s: string) => norm(s).replace(/[^a-z0-9]/g, '')

/**
 * Busca tolerante: ignora acento, maiúscula, espaço e hífen ("ender3", "Ender-3" e "ender 3" acham a
 * Ender 3). Cada palavra digitada precisa aparecer na marca, no nome ou num apelido.
 */
export function searchModels(query: string, list: PrinterModel[] = PRINTER_MODELS): PrinterModel[] {
  const words = norm(query).split(/\s+/).map(compact).filter(Boolean)
  if (words.length === 0) return list
  return list.filter((m) => {
    const hay = compact([m.brand, m.name, ...(m.aliases ?? [])].join(' '))
    return words.every((w) => hay.includes(w))
  })
}

const POWER_FROM_LABEL: Record<PowerFrom, string> = { fabricante: 'dado do fabricante', medicao: 'medida em teste', estimativa: 'estimativa' }

/** Resumo de uma linha para a lista: volume, fechada, fora de linha. */
export function modelSummary(m: PrinterModel): string {
  const parts: string[] = []
  if (m.buildMm) parts.push(`${m.buildMm.join('×')} mm`)
  if (m.enclosed) parts.push('fechada')
  if (m.discontinued) parts.push('fora de linha')
  return parts.join(' · ')
}

/** Detalhes do modelo escolhido, dizendo o que é do fabricante e o que é estimativa. */
export function modelDetails(m: PrinterModel): string {
  const parts = [`Consumo médio de ${m.powerW} W (${POWER_FROM_LABEL[m.powerFrom]})`]
  if (m.maxSpeedMms) parts.push(`até ${m.maxSpeedMms} mm/s`)
  return `${parts.join(', ')}.${m.note ? ` ${m.note}` : ''}`
}

/** Campos do cadastro que o modelo preenche (o resto da impressora fica como está). */
export function modelFields(m: PrinterModel): Pick<PrinterProfile, 'name' | 'powerW' | 'purchaseCents' | 'lifeHours' | 'maintenanceCentsPerHour' | 'gramsPerHour'> {
  return { name: m.name, powerW: m.powerW, purchaseCents: m.purchaseCents, lifeHours: m.lifeHours, maintenanceCentsPerHour: m.maintenanceCentsPerHour, gramsPerHour: m.gramsPerHour }
}

/** Impressora nova a partir de um modelo. Sem agente na conta, a IA de falhas vem desligada (só funciona com ele). */
export function printerFromModel(m: PrinterModel, id: string, hasAgent: boolean): PrinterProfile {
  return { id, ...modelFields(m), ai: { ...DEFAULT_PRINTER_AI, enabled: hasAgent }, updatedAt: '', deleted: false }
}
