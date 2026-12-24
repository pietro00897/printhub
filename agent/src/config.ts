import { readFile } from 'node:fs/promises'

export type SlicerKind = 'orca' | 'orca-flashforge'
export type BrowserKind = 'msedge' | 'chromium' | 'chrome'

export interface SlicerConfig {
  exe: string
  profilesDir: string
  /** Pasta de dados do Orca (`--datadir`), para resolver a herança dos perfis do usuário. */
  dataDir: string | null
}

export interface AgentConfig {
  name: string
  locationId: string | null
  supabaseUrl: string
  supabaseAnonKey: string
  slicers: Partial<Record<SlicerKind, SlicerConfig>>
  market: { amazon: boolean; shopee: boolean; browser: BrowserKind }
  printers: PrinterConfig[]
  ai: AiConfig
  watchFolders: WatchFolderConfig[]
}

export type WatchSource = 'flash-studio' | 'orcaslicer' | 'folder'

/** De onde veio um fatiado do catálogo: as pastas vigiadas, ou a pasta de gcodes de uma impressora Moonraker. */
export type CatalogSource = WatchSource | 'moonraker'

/** Pasta que o agente vigia atrás de arquivos fatiados. `path` e `logDir` aceitam variáveis `%VAR%`. */
export interface WatchFolderConfig {
  path: string
  source: WatchSource
  recursive: boolean
  /** Minúsculas, com ponto. */
  extensions: string[]
  /** Só `flash-studio`: pasta dos logs do fatiador (nome do projeto e slots do IFS). */
  logDir: string | null
}

export interface AiConfig {
  enabled: boolean
  intervalS: number
  /** null = `<baseDir>/models/failure.onnx` */
  modelPath: string | null
  modelUrl: string
  modelSha256: string
  threads: number
}

export const DEFAULT_MODEL_URL = 'https://www.obico.io/static_pub/ml-models/model-weights-5a6b1be1fa.onnx'
export const DEFAULT_MODEL_SHA256 = '0a6ebd8e30dbf6a450c50f9c0a5406f04ba7eb1c99fd5996e888c78bb383b9aa'

export interface MoonrakerPrinterConfig {
  printerId: string
  driver: 'moonraker'
  /** null quando só há `discover`: o agente acha o IP pelo hostname. */
  host: string | null
  /** Procura a impressora na rede pelo hostname do Moonraker (`/printer/info`); com `host`, só entra quando ele falha. */
  discover: { hostname: string } | null
  apiKey: string | null
  camera: { snapshotUrl: string | null; streamUrl: string | null }
  /** null desliga a capability de luz */
  lightGcode: { on: string; off: string } | null
}

export interface FlashforgePrinterConfig {
  printerId: string
  driver: 'flashforge'
  host: string
  serialNumber: string
  checkCode: string
}

/** AD5X sem modo LAN: só leitura (status pela 8899 e câmera pela 8080), sem credenciais. */
export interface FlashforgeReadonlyPrinterConfig {
  printerId: string
  driver: 'flashforge-readonly'
  host: string
}

export type PrinterConfig = MoonrakerPrinterConfig | FlashforgePrinterConfig | FlashforgeReadonlyPrinterConfig

export interface ConfigFs {
  readFile(path: string): Promise<string>
}

const defaultFs: ConfigFs = { readFile: (path) => readFile(path, 'utf8') }

const SLICER_KINDS: SlicerKind[] = ['orca', 'orca-flashforge']
const BROWSERS: BrowserKind[] = ['msedge', 'chromium', 'chrome']

function fail(field: string, expected: string): never {
  throw new Error(`Configuração inválida: o campo "${field}" ${expected}.`)
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function requireString(obj: Record<string, unknown>, key: string, field = key): string {
  const v = obj[key]
  if (v === undefined) fail(field, 'é obrigatório')
  if (typeof v !== 'string' || v.trim() === '') fail(field, 'deve ser um texto não vazio')
  return v
}

function optionalBool(obj: Record<string, unknown>, key: string, field: string, fallback: boolean): boolean {
  const v = obj[key]
  if (v === undefined) return fallback
  if (typeof v !== 'boolean') fail(field, 'deve ser verdadeiro ou falso')
  return v
}

function optionalString(obj: Record<string, unknown>, key: string, field: string): string | null {
  const v = obj[key]
  if (v === undefined || v === null) return null
  if (typeof v !== 'string' || v.trim() === '') fail(field, 'deve ser um texto não vazio')
  return v
}

function optionalInt(obj: Record<string, unknown>, key: string, field: string, fallback: number, min: number): number {
  const v = obj[key]
  if (v === undefined) return fallback
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min) fail(field, `deve ser um número inteiro maior ou igual a ${min}`)
  return v
}

function parseAi(raw: unknown): AiConfig {
  const ai: AiConfig = {
    enabled: true,
    intervalS: 15,
    modelPath: null,
    modelUrl: DEFAULT_MODEL_URL,
    modelSha256: DEFAULT_MODEL_SHA256,
    threads: 2,
  }
  if (raw === undefined) return ai
  if (!isObject(raw)) fail('ai', 'deve ser um objeto')
  const sha = optionalString(raw, 'modelSha256', 'ai.modelSha256')
  if (sha !== null && !/^[0-9a-fA-F]{64}$/.test(sha)) fail('ai.modelSha256', 'deve ter 64 caracteres hexadecimais')
  return {
    enabled: optionalBool(raw, 'enabled', 'ai.enabled', true),
    intervalS: optionalInt(raw, 'intervalS', 'ai.intervalS', 15, 1),
    modelPath: optionalString(raw, 'modelPath', 'ai.modelPath'),
    modelUrl: optionalString(raw, 'modelUrl', 'ai.modelUrl') ?? ai.modelUrl,
    modelSha256: sha?.toLowerCase() ?? ai.modelSha256,
    threads: optionalInt(raw, 'threads', 'ai.threads', 2, 1),
  }
}

const DEFAULT_LIGHT_GCODE = {
  on: 'SET_LED LED=chamber_light WHITE=1',
  off: 'SET_LED LED=chamber_light WHITE=0',
}

function parseMoonraker(entry: Record<string, unknown>, printerId: string, f: string): MoonrakerPrinterConfig {
  let discover: MoonrakerPrinterConfig['discover'] = null
  if (entry.discover !== undefined && entry.discover !== null) {
    if (!isObject(entry.discover)) fail(`${f}.discover`, 'deve ser um objeto com "hostname"')
    discover = { hostname: requireString(entry.discover, 'hostname', `${f}.discover.hostname`).trim() }
  }
  const host = discover ? optionalString(entry, 'host', `${f}.host`) : requireString(entry, 'host', `${f}.host`)
  let camera = { snapshotUrl: null as string | null, streamUrl: null as string | null }
  if (entry.camera !== undefined && entry.camera !== null) {
    if (!isObject(entry.camera)) fail(`${f}.camera`, 'deve ser um objeto')
    camera = {
      snapshotUrl: optionalString(entry.camera, 'snapshotUrl', `${f}.camera.snapshotUrl`),
      streamUrl: optionalString(entry.camera, 'streamUrl', `${f}.camera.streamUrl`),
    }
  }
  let lightGcode: MoonrakerPrinterConfig['lightGcode'] = DEFAULT_LIGHT_GCODE
  if (entry.lightGcode === null) lightGcode = null
  else if (entry.lightGcode !== undefined) {
    if (!isObject(entry.lightGcode)) fail(`${f}.lightGcode`, 'deve ser um objeto com "on" e "off"')
    lightGcode = {
      on: requireString(entry.lightGcode, 'on', `${f}.lightGcode.on`),
      off: requireString(entry.lightGcode, 'off', `${f}.lightGcode.off`),
    }
  }
  return { printerId, driver: 'moonraker', host, discover, apiKey: optionalString(entry, 'apiKey', `${f}.apiKey`), camera, lightGcode }
}

function parsePrinters(raw: unknown): PrinterConfig[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) fail('printers', 'deve ser uma lista')
  const seen = new Set<string>()
  return raw.map((entry, i): PrinterConfig => {
    const f = `printers[${i}]`
    if (!isObject(entry)) fail(f, 'deve ser um objeto')
    const printerId = requireString(entry, 'printerId', `${f}.printerId`)
    if (seen.has(printerId)) fail(`${f}.printerId`, 'está repetido')
    seen.add(printerId)
    if (entry.driver === 'moonraker') return parseMoonraker(entry, printerId, f)
    const host = requireString(entry, 'host', `${f}.host`)
    if (entry.driver === 'flashforge') {
      return {
        printerId,
        driver: 'flashforge',
        host,
        serialNumber: requireString(entry, 'serialNumber', `${f}.serialNumber`),
        checkCode: requireString(entry, 'checkCode', `${f}.checkCode`),
      }
    }
    if (entry.driver === 'flashforge-readonly') {
      // só o nome ou IP: sem esquema, porta nem caminho (o driver usa as portas 8899 e 8080)
      if (!/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host)) fail(`${f}.host`, 'deve ser só o nome ou o IP da impressora, sem http://, porta nem caminho')
      return { printerId, driver: 'flashforge-readonly', host }
    }
    fail(`${f}.driver`, 'deve ser "moonraker", "flashforge" ou "flashforge-readonly"')
  })
}

const WATCH_SOURCES: WatchSource[] = ['flash-studio', 'orcaslicer', 'folder']

/** Pastas vigiadas por padrão no Windows (onde o OrcaSlicer e o Orca-Flashforge salvam os fatiados); nas outras plataformas, nenhuma. */
export function defaultWatchFolders(platform: string): WatchFolderConfig[] {
  if (platform !== 'win32') return []
  return [
    {
      path: String.raw`%TEMP%\orca-flashforge\slice`,
      source: 'flash-studio',
      recursive: false,
      extensions: ['.3mf'],
      logDir: String.raw`%APPDATA%\Orca-Flashforge\log`,
    },
    { path: String.raw`%TEMP%\orcaslicer_model`, source: 'orcaslicer', recursive: true, extensions: ['.gcode'], logDir: null },
  ]
}

function parseWatchFolders(raw: unknown, platform: string): WatchFolderConfig[] {
  if (raw === undefined) return defaultWatchFolders(platform)
  if (!Array.isArray(raw)) fail('watchFolders', 'deve ser uma lista')
  return raw.map((entry, i): WatchFolderConfig => {
    const f = `watchFolders[${i}]`
    if (!isObject(entry)) fail(f, 'deve ser um objeto')
    const path = requireString(entry, 'path', `${f}.path`).trim()
    let source: WatchSource = 'folder'
    if (entry.source !== undefined) {
      if (typeof entry.source !== 'string' || !WATCH_SOURCES.includes(entry.source as WatchSource)) {
        fail(`${f}.source`, `deve ser um destes: ${WATCH_SOURCES.join(', ')}`)
      }
      source = entry.source as WatchSource
    }
    let extensions = ['.3mf', '.gcode', '.gx']
    if (entry.extensions !== undefined) {
      if (!Array.isArray(entry.extensions) || entry.extensions.length === 0) fail(`${f}.extensions`, 'deve ser uma lista com ao menos uma extensão')
      extensions = entry.extensions.map((e, j) => {
        if (typeof e !== 'string' || !/^\.[^\s./\\]+$/.test(e.trim())) fail(`${f}.extensions[${j}]`, 'deve ser uma extensão com ponto, como ".3mf"')
        return e.trim().toLowerCase()
      })
    }
    const logDir = optionalString(entry, 'logDir', `${f}.logDir`)
    if (logDir !== null && source !== 'flash-studio') fail(`${f}.logDir`, 'só vale para a fonte "flash-studio"')
    return { path, source, recursive: optionalBool(entry, 'recursive', `${f}.recursive`, false), extensions, logDir }
  })
}

export function parseConfig(raw: unknown, platform: string = process.platform): AgentConfig {
  if (!isObject(raw)) fail('(raiz)', 'deve ser um objeto JSON')
  const name = requireString(raw, 'name')
  const supabaseUrl = requireString(raw, 'supabaseUrl')
  const supabaseAnonKey = requireString(raw, 'supabaseAnonKey')

  let locationId: string | null = null
  if (raw.locationId !== undefined && raw.locationId !== null) {
    if (typeof raw.locationId !== 'string') fail('locationId', 'deve ser um texto')
    locationId = raw.locationId
  }

  const slicers: AgentConfig['slicers'] = {}
  if (raw.slicers !== undefined) {
    if (!isObject(raw.slicers)) fail('slicers', 'deve ser um objeto')
    for (const kind of SLICER_KINDS) {
      const entry = raw.slicers[kind]
      if (entry === undefined) continue
      if (!isObject(entry)) fail(`slicers.${kind}`, 'deve ser um objeto')
      slicers[kind] = {
        exe: requireString(entry, 'exe', `slicers.${kind}.exe`),
        profilesDir: requireString(entry, 'profilesDir', `slicers.${kind}.profilesDir`),
        dataDir: optionalString(entry, 'dataDir', `slicers.${kind}.dataDir`),
      }
    }
  }

  let market: AgentConfig['market'] = {
    amazon: true,
    shopee: true,
    browser: platform === 'win32' ? 'msedge' : 'chromium',
  }
  if (raw.market !== undefined) {
    if (!isObject(raw.market)) fail('market', 'deve ser um objeto')
    let browser = market.browser
    if (raw.market.browser !== undefined) {
      if (typeof raw.market.browser !== 'string' || !BROWSERS.includes(raw.market.browser as BrowserKind)) {
        fail('market.browser', `deve ser um destes: ${BROWSERS.join(', ')}`)
      }
      browser = raw.market.browser as BrowserKind
    }
    market = {
      amazon: optionalBool(raw.market, 'amazon', 'market.amazon', true),
      shopee: optionalBool(raw.market, 'shopee', 'market.shopee', true),
      browser,
    }
  }

  return {
    name,
    locationId,
    supabaseUrl,
    supabaseAnonKey,
    slicers,
    market,
    printers: parsePrinters(raw.printers),
    ai: parseAi(raw.ai),
    watchFolders: parseWatchFolders(raw.watchFolders, platform),
  }
}

export async function loadConfig(
  path: string,
  fs: ConfigFs = defaultFs,
  platform: string = process.platform,
): Promise<AgentConfig> {
  let text: string
  try {
    text = await fs.readFile(path)
  } catch {
    throw new Error(`Não consegui ler o arquivo de configuração: ${path}`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error(`O arquivo de configuração não é um JSON válido: ${path}`)
  }
  return parseConfig(raw, platform)
}
