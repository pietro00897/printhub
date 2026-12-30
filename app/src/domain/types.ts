import type { ParsedSlice } from '../parser/types'

export interface Syncable {
  id: string
  updatedAt: string
  deleted: boolean
}

export interface PrinterProfile extends Syncable {
  name: string
  powerW: number
  purchaseCents: number
  lifeHours: number
  maintenanceCentsPerHour: number
  slicer?: SlicerKind
  slicePresets?: SlicePresets
  /** Registros antigos não têm: use os padrões (ligada, média, só avisar). */
  ai?: PrinterAiSettings
  /** Média de g/h para estimar o tempo pelo volume; ausente = 15. */
  gramsPerHour?: number
}

export type AiSensitivity = 'baixa' | 'media' | 'alta'

export interface PrinterAiSettings {
  enabled: boolean
  sensitivity: AiSensitivity
  /** 0 = só avisar */
  autoPauseMin: number
}

export const DEFAULT_PRINTER_AI: PrinterAiSettings = { enabled: true, sensitivity: 'media', autoPauseMin: 0 }

export type SlicerKind = 'orca' | 'orca-flashforge'

export interface SlicePresets {
  machine?: string
  process?: string
  filament?: string
}

export interface Filament extends Syncable {
  brand: string
  type: string
  colorName: string
  colorHex: string
  pricePaidCents: number
  spoolWeightG: number
  archived: boolean
}

export type PdfStyle = 'placa' | 'claro' | 'vitrine' | 'compacto'

export interface ItemImage {
  dataUrl: string
  source: 'upload' | 'model'
}

export interface CostSettings extends Syncable {
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
  packagingCents: number
  quoteValidityDays: number
  lowStockG: number
  headerName: string
  headerContact: string
  /** Registros antigos não têm: servidor padrão https://ntfy.sh e tópico vazio. */
  ntfyServer?: string
  ntfyTopic?: string
  /** Estilo padrão do PDF dos orçamentos; ausente = 'placa'. */
  pdfStyle?: PdfStyle
  /** Preenchimento efetivo da estimativa por volume (5 a 100); ausente = 40. */
  estimateFillPercent?: number
  /** Preço mínimo por pedido; ausente ou 0 = desligado. */
  minOrderCents?: number
  /** Quando a pessoa concluiu ou pulou a configuração inicial; ausente = nunca (registros antigos também). */
  onboardingDoneAt?: string
  /** Apaga sozinho os orçamentos parados há mais que estes dias (não aprovados e sem projeto nem cliente); ausente ou 0 = nunca. */
  quoteCleanupDays?: number
}

/** Quando a taxa fixa do canal é cobrada: uma vez por pedido ou a cada unidade vendida. */
export type ChannelFeePer = 'order' | 'unit'

/** Faixa de preço do canal: até `upToCents` (inclusive) valem esta comissão e esta taxa fixa. */
export interface ChannelTier {
  upToCents: number
  commissionPct: number
  fixedFeeCents: number
}

export interface SalesChannel extends Syncable {
  name: string
  /** Com faixas, vale acima da última faixa. */
  commissionPct: number
  /** Com faixas, vale acima da última faixa. */
  fixedFeeCents: number
  /** Registros antigos não têm: 'order' (como sempre foi). */
  feePer?: ChannelFeePer
  /** Faixas por preço (unitário com `feePer: 'unit'`, do pedido com 'order'); ausente ou vazio = sem faixas. */
  tiers?: ChannelTier[]
}

/** Desconto do orçamento: `value` em % (0 a 100) ou em centavos. */
export interface QuoteDiscount {
  kind: 'pct' | 'cents'
  value: number
}

export interface QuoteMaterial {
  filamentId: string
  grams: number
}

export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'rejected'

export const STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: 'Rascunho',
  sent: 'Enviado',
  approved: 'Aprovado',
  rejected: 'Recusado',
}

export interface QuoteOverrides {
  failureRatePct?: number
  marginPct?: number
}

export interface CalcBreakdown {
  filamentCents: number
  energyCents: number
  wearCents: number
  laborCents: number
  unitCostCents: number
  totalCostCents: number
  suggestedPriceCents: number
  finalPriceCents: number
  commissionCents: number
  profitCents: number
  effectiveMarginPct: number
  /** Preço antes do desconto; só aparece com desconto. */
  listPriceCents?: number
  /** Desconto em centavos; só aparece com desconto. */
  discountCents?: number
  /** O sugerido subiu para o preço mínimo por pedido (o valor do mínimo); ausente = não subiu. */
  minimumCents?: number
}

export interface QuoteItem {
  id: string
  name: string
  printerId: string
  printHours: number // por unidade
  laborHours: number // por unidade
  quantity: number // >= 1
  materials: QuoteMaterial[] // gramas por unidade
  unitPriceCents: number | null // null = usar o sugerido
  image?: ItemImage | null
  /** Peso e tempo vêm da estimativa por volume; ausente = false. */
  estimated?: boolean
}

export interface ItemBreakdown {
  itemId: string
  costCents: number // custo do item × quantidade, com falha
  suggestedUnitCents: number
  unitPriceCents: number // final (editado ou sugerido)
  subtotalCents: number // unitPriceCents × quantity
  /** Com desconto: unitário e subtotal antes dele (`unitPriceCents`/`subtotalCents` já vêm com o desconto). */
  listUnitPriceCents?: number
  listSubtotalCents?: number
}

// filament/energy/wear/labor = TOTAIS do pedido (somados e × quantidade, sem falha).
// unitCostCents = Σ costCents dos itens. finalPriceCents = Σ subtotalCents.
export interface QuoteItemsBreakdown extends CalcBreakdown {
  items: ItemBreakdown[]
}

export interface SnapshotItem {
  itemId: string
  name: string
  printerName: string
  quantity: number
  materials: { label: string; grams: number; pricePerKgCents: number }[]
  costCents: number
  unitPriceCents: number
  subtotalCents: number
  imageDataUrl?: string | null
}

export interface QuoteSnapshot {
  breakdown: CalcBreakdown
  items?: SnapshotItem[]
  printerName?: string
  channelName: string
  materials?: { label: string; grams: number; pricePerKgCents: number }[]
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
  /** Congelados na gravação: o PDF reproduz o que foi salvo. */
  showImages?: boolean
  pdfStyle?: PdfStyle | null
}

export interface Quote extends Syncable {
  customer: string
  description: string
  items?: QuoteItem[]
  quantity?: number // só registros antigos
  channelId: string
  printerId?: string // só registros antigos
  printHours?: number // só registros antigos
  laborHours?: number // só registros antigos
  packagingCents: number
  shippingCents: number
  materials?: QuoteMaterial[] // só registros antigos
  overrides: QuoteOverrides
  finalPriceCents?: number | null // só registros antigos
  status: QuoteStatus
  publicToken: string
  pdfUrl: string | null
  snapshot: QuoteSnapshot | null
  /** Ausente = automático (liga se algum item tem imagem). */
  showImages?: boolean
  /** null/ausente = padrão das Config. */
  pdfStyle?: PdfStyle | null
  /** Cliente cadastrado ligado a este orçamento (ausente em orçamentos antigos ou sem cliente cadastrado). */
  clientId?: string
  /** null/ausente = sem desconto. */
  discount?: QuoteDiscount | null
  createdAt: string
}

export interface Listing {
  title: string
  priceCents: number
  url: string
  image?: string
}

export interface PriceSummary {
  minCents: number
  medianCents: number
  maxCents: number
  count: number
}

export type MarketSource = 'mercadolivre' | 'shopee' | 'amazon'

export interface MarketSourceResult {
  source: MarketSource
  status: 'ok' | 'blocked' | 'error' | 'empty'
  summary: PriceSummary | null
  listings: Listing[]
  fallbackUrl: string
  message?: string
}

export interface MarketSearch extends Syncable {
  quoteId: string | null
  keywords: string
  createdAt: string
  results: MarketSourceResult[]
}

export type ProjectStatus = 'approved' | 'queued' | 'printing' | 'finishing' | 'ready' | 'delivered' | 'cancelled'

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  approved: 'Aprovado',
  queued: 'Na fila',
  printing: 'Imprimindo',
  finishing: 'Acabamento',
  ready: 'Pronto',
  delivered: 'Entregue',
  cancelled: 'Cancelado',
}

export const FROZEN_PROJECT_STATUSES: ProjectStatus[] = ['delivered', 'cancelled']

export type PartStatus = 'todo' | 'printing' | 'printed' | 'failed'

export const PART_STATUS_LABELS: Record<PartStatus, string> = { todo: 'A imprimir', printing: 'Imprimindo', printed: 'Impressa', failed: 'Falhou' }

export type FileKind = 'stl' | '3mf' | 'obj' | 'gcode' | 'photo' | 'other'

/** Perda de uma impressão cancelada/interrompida da peça (FT10). `historyId` torna o registro idempotente. */
export interface PartWaste {
  historyId: string
  grams: number
  cents: number
}

export interface Part {
  id: string
  name: string
  printerId: string
  printHours: number
  quantity: number
  reprints: number
  materials: QuoteMaterial[]
  status: PartStatus
  fileIds: string[]
  /** Desperdício das canceladas: entra no custo da peça, fora de `partDeductions` (não conta como baixa da peça). */
  waste?: PartWaste[]
  /** Unidades já impressas (0 a `quantity`). Ausente = 0, ou `quantity` se a peça está "impressa". */
  printedCount?: number
}

export interface FileRef {
  id: string
  name: string
  kind: FileKind
  mime: string
  sizeBytes: number
  thumbDataUrl: string | null
  deviceId: string
  partId: string | null
  createdAt: string
}

export interface PartBreakdown {
  partId: string
  filamentCents: number
  energyCents: number
  wearCents: number
  costCents: number
}

export interface ProjectBreakdown {
  parts: PartBreakdown[]
  laborCents: number
  totalCostCents: number
  suggestedPriceCents: number
  finalPriceCents: number
  commissionCents: number
  profitCents: number
  effectiveMarginPct: number
}

export interface ProjectSnapshot {
  breakdown: ProjectBreakdown
  channelName: string
  parts: { partId: string; printerName: string; materials: { label: string; grams: number; pricePerKgCents: number }[] }[]
  energyCentsPerKwh: number
  laborCentsPerHour: number
  failureRatePct: number
  marginPct: number
}

export interface Project extends Syncable {
  name: string
  customer: string
  /** Cliente cadastrado ligado ao projeto (ausente em projetos antigos: vale o nome em `customer`). */
  clientId?: string
  quoteId: string | null
  status: ProjectStatus
  channelId: string
  laborHours: number
  packagingCents: number
  shippingCents: number
  overrides: QuoteOverrides
  finalPriceCents: number | null
  dueDate: string | null
  notes: string
  parts: Part[]
  files: FileRef[]
  snapshot: ProjectSnapshot | null
  createdAt: string
}

export interface Location extends Syncable {
  name: string
  order: number
  archived: boolean
}

export type SpoolStatus = 'active' | 'empty' | 'archived'

export interface Spool extends Syncable {
  filamentId: string
  locationId: string
  code: string
  initialNetG: number
  tareG: number
  status: SpoolStatus
  tagUid: string | null
  notes: string
  createdAt: string
  /** Preço pago por este rolo (centavos, pelo `initialNetG`). Ausente = usa o preço do filamento. */
  pricePaidCents?: number
}

/** Rolo carregado numa impressora: um registro por slot (id `load:<printerId>:<tool>`). */
export interface PrinterLoad extends Syncable {
  printerId: string
  tool: number
  spoolId: string
}

export const CLIENT_STAGES = ['orcamento', 'fazer', 'pronto', 'entregue', 'pago'] as const
export type ClientStage = (typeof CLIENT_STAGES)[number]

/** Um pedido do cliente: `total` peças pedidas e `delivered` já entregues (ex.: 45 de 100). */
export interface ClientOrder {
  id: string
  title: string
  total: number
  delivered: number
  /** valor do pedido em centavos; opcional (ausente ou 0 = sem valor) */
  valueCents?: number
  /** Projeto criado a partir deste pedido ("Transformar em projeto"); o pedido fica guardado como estava. */
  projectId?: string
}

/** Cliente da lista de pedidos. `position` é a prioridade manual (menor = primeiro). */
export interface Client extends Syncable {
  name: string
  stage: ClientStage
  position: number
  orders: ClientOrder[]
  notes: string
  /** WhatsApp do cliente, como foi digitado (opcional). Fica só na conta de quem usa o app. */
  phone?: string
}

export type SpoolEventKind = 'create' | 'weigh' | 'consume' | 'move' | 'adjust'

export interface SpoolEvent extends Syncable {
  spoolId: string
  kind: SpoolEventKind
  at: string
  netG: number | null
  deltaG: number | null
  fromLocationId: string | null
  toLocationId: string | null
  projectId: string | null
  partId: string | null
  note: string
}

export type AgentPresets = Partial<Record<SlicerKind, { machine?: string[]; process?: string[]; filament?: string[] }>>

export type PrinterCapability = 'pause' | 'upload' | 'temp' | 'light' | 'jog' | 'home' | 'homeAxes' | 'camera' | 'ifs'

export interface AgentPrinter {
  printerId: string
  driver: 'moonraker' | 'flashforge' | 'flashforge-readonly'
  capabilities: PrinterCapability[]
  cameraStreamUrl: string | null
}

export type WatchSource = 'flash-studio' | 'orcaslicer' | 'folder'

/** Pasta que o app pede ao agente para vigiar (`agents.watch_folders`). */
export interface WatchFolder {
  path: string
  source: WatchSource
  recursive: boolean
}

/** Pasta que o agente informou estar usando (`agents.watch_folders_active`). */
export interface ActiveWatchFolder {
  path: string
  resolvedPath: string | null
  source: string
  recursive: boolean
  extensions: string[]
  status: 'ok' | 'missing' | 'error'
  message?: string
}

export interface Agent {
  id: string
  name: string
  locationId: string | null
  platform: string
  version: string
  capabilities: string[]
  presets: AgentPresets
  /** Impressoras que o agente enxerga (sem segredos). */
  printers?: AgentPrinter[]
  /** Pastas desejadas (null = padrão do agente). */
  watchFolders?: WatchFolder[] | null
  /** Pastas que o agente aplicou, com o estado de cada uma. */
  watchFoldersActive?: ActiveWatchFolder[]
  watchFoldersAppliedAt?: string | null
  watchFoldersUpdatedAt?: string | null
  paused: boolean
  lastSeen: string | null
  createdAt: string
}

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'

/** Uma peça da mesa: arquivo no storage e quantas cópias vão juntas. */
export interface SliceInput {
  path: string
  fileName: string
  copies: number
}

export interface SlicePayload {
  slicer: SlicerKind
  inputPath: string
  fileName: string
  /** Só no trabalho da mesa (capacidade `slice-multi:<slicer>`); inputPath/fileName repetem o primeiro. */
  inputs?: SliceInput[]
  machine: string
  process: string
  filaments: string[]
  plate: number
}

export interface SliceResult {
  parsed: ParsedSlice
  outputPath: string
  outputName: string
  log: string[]
}

export interface MarketPayload {
  source: 'amazon' | 'shopee'
  keywords: string
}

export interface NotifyPayload {
  title: string
  message: string
}

export type PrinterState = 'offline' | 'idle' | 'printing' | 'paused' | 'finished' | 'error'

export interface PrinterStatus {
  printerId: string
  agentId: string | null
  state: PrinterState
  /** 0 a 1 */
  progress: number
  fileName: string | null
  elapsedS: number | null
  remainingS: number | null
  nozzle: number | null
  nozzleTarget: number | null
  bed: number | null
  bedTarget: number | null
  light: boolean | null
  message: string | null
  snapshotPath: string | null
  aiState: AiState
  aiScore: number | null
  updatedAt: string
}

export type AiState = 'off' | 'warming' | 'watching' | 'alert' | 'error'

export type AiAlertStatus = 'open' | 'ignored' | 'paused' | 'auto_paused' | 'resolved'

export interface AiAlert {
  id: string
  printerId: string
  createdAt: string
  score: number
  snapshotPath: string | null
  status: AiAlertStatus
  resolvedAt: string | null
  resolvedBy: 'app' | 'ntfy' | 'agent' | null
}

export interface PrintHistory {
  id: string
  printerId: string
  fileName: string
  startedAt: string
  finishedAt: string
  result: 'completed' | 'cancelled' | 'error'
  grams: { tool: number; grams: number }[] | null
  projectId: string | null
  partId: string | null
  deducted: boolean
  /** Quanto foi impresso (0–1) quando o fim não foi "concluída"; null se a impressora não informa. */
  progress: number | null
  externalId: string | null
}

export type PrinterCommand =
  /** `fileName` = arquivo que o app viu imprimindo; o agente recusa se a impressão mudou. */
  | { action: 'pause' | 'resume' | 'cancel'; fileName?: string }
  /** `cleanup: true` só quando o app mesmo enviou o arquivo ao `job-files` para esta impressão: o agente o apaga depois. */
  | { action: 'print'; path: string; fileName: string; projectId?: string; partId?: string; ifs?: { toolSlots: number[] }; cleanup?: boolean }
  | { action: 'temp'; target: 'nozzle' | 'bed'; value: number }
  | { action: 'light'; on: boolean }
  | { action: 'home'; axes: ('x' | 'y' | 'z')[] }
  | { action: 'jog'; axis: 'x' | 'y' | 'z'; mm: number }

export type PrinterPayload = PrinterCommand & { printerId: string }

export interface Job {
  id: string
  kind: 'slice' | 'market' | 'printer' | 'notify'
  status: JobStatus
  requires: string
  payload: SlicePayload | MarketPayload | PrinterPayload | NotifyPayload
  result: SliceResult | MarketSourceResult | null
  error: string | null
  agentId: string | null
  attempts: number
  createdAt: string
  claimedAt: string | null
  heartbeatAt: string | null
  finishedAt: string | null
}
