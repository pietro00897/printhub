import { readFile } from 'node:fs/promises'

export type SlicerKind = 'orca' | 'orca-flashforge'
export type BrowserKind = 'msedge' | 'chromium' | 'chrome'

export interface SlicerConfig {
  exe: string
  profilesDir: string
}

export interface AgentConfig {
  name: string
  locationId: string | null
  supabaseUrl: string
  supabaseAnonKey: string
  slicers: Partial<Record<SlicerKind, SlicerConfig>>
  market: { amazon: boolean; shopee: boolean; browser: BrowserKind }
}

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

  return { name, locationId, supabaseUrl, supabaseAnonKey, slicers, market }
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
