import { supabase } from '../cloud/supabase'

/** `moonraker` chega no próximo PR; qualquer outra string é aceita sem quebrar. */
export type SlicedSource = 'flash-studio' | 'orcaslicer' | 'folder' | 'moonraker'

export interface SlicedMaterial {
  tool: number
  grams: number | null
  type: string | null
  colorHex: string | null
}

export interface SlicedFile {
  id: string
  agentId: string | null
  source: string
  fileName: string
  projectName: string | null
  storagePath: string
  thumbPath: string | null
  materials: SlicedMaterial[]
  hours: number | null
  printerModel: string | null
  warnings: string[]
  sizeBytes: number
  createdAt: string
}

export type SlicedErrorKind = 'offline' | 'auth' | 'unavailable' | 'unknown'

export class SlicedError extends Error {
  readonly kind: SlicedErrorKind
  constructor(kind: SlicedErrorKind, message: string) {
    super(message)
    this.name = 'SlicedError'
    this.kind = kind
  }
}

const MESSAGES: Record<SlicedErrorKind, string> = {
  offline: 'Sem internet. Confira a conexão e tente de novo.',
  auth: 'Entre na sua conta para ver os fatiados.',
  unavailable: 'A nuvem não está disponível agora. Tente de novo em instantes.',
  unknown: 'Não consegui carregar os fatiados.',
}

interface RawError {
  message?: string
  status?: number
  statusCode?: number | string
  code?: string
}

/** Converte qualquer falha (supabase, fetch, storage) em `SlicedError` tipado. */
export function classifySlicedError(e: unknown): SlicedError {
  if (e instanceof SlicedError) return e
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return new SlicedError('offline', MESSAGES.offline)
  const err = (e ?? {}) as RawError
  const msg = String(err.message ?? '')
  if (e instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return new SlicedError('offline', MESSAGES.offline)
  }
  const status = Number(err.status ?? err.statusCode)
  if (status === 401 || status === 403 || /jwt|not authenticated|unauthorized|row-level security/i.test(msg) || err.code === 'PGRST301') {
    return new SlicedError('auth', MESSAGES.auth)
  }
  if (
    (status >= 500 && status <= 599) ||
    /bucket not found|does not exist|schema cache|could not find the table|invalid api key/i.test(msg) ||
    err.code === '42P01' ||
    err.code === 'PGRST205'
  ) {
    return new SlicedError('unavailable', MESSAGES.unavailable)
  }
  return new SlicedError('unknown', MESSAGES.unknown)
}

interface SlicedRow {
  id: string
  agent_id?: string | null
  source?: string | null
  file_name?: string | null
  project_name?: string | null
  storage_path?: string | null
  thumb_path?: string | null
  materials?: unknown
  hours?: number | string | null
  printer_model?: string | null
  warnings?: unknown
  size_bytes?: number | string | null
  created_at?: string | null
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null
}

function materialsFromJson(v: unknown): SlicedMaterial[] {
  if (!Array.isArray(v)) return []
  const out: SlicedMaterial[] = []
  for (const m of v) {
    if (!m || typeof m !== 'object') continue
    const o = m as Record<string, unknown>
    out.push({ tool: num(o.tool) ?? out.length, grams: num(o.grams), type: str(o.type), colorHex: str(o.colorHex) })
  }
  return out
}

export function fromRow(r: SlicedRow): SlicedFile {
  return {
    id: r.id,
    agentId: r.agent_id ?? null,
    source: r.source ?? 'folder',
    fileName: r.file_name ?? '',
    projectName: str(r.project_name),
    storagePath: r.storage_path ?? '',
    thumbPath: str(r.thumb_path),
    materials: materialsFromJson(r.materials),
    hours: num(r.hours),
    printerModel: str(r.printer_model),
    warnings: Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === 'string') : [],
    sizeBytes: num(r.size_bytes) ?? 0,
    createdAt: r.created_at ?? '',
  }
}

const COLUMNS =
  'id, agent_id, source, file_name, project_name, storage_path, thumb_path, materials, hours, printer_model, warnings, size_bytes, created_at'

export async function listSlicedFiles({ limit = 50 }: { limit?: number } = {}): Promise<SlicedFile[]> {
  try {
    const { data: auth } = await supabase.auth.getSession()
    if (!auth.session) throw new SlicedError('auth', MESSAGES.auth)
    const { data, error } = await supabase.from('sliced_files').select(COLUMNS).order('created_at', { ascending: false }).limit(limit)
    if (error) throw error
    return ((data ?? []) as SlicedRow[]).map(fromRow)
  } catch (e) {
    throw classifySlicedError(e)
  }
}

const EXT_RE = /\.gcode\.3mf$|\.(gcode|gco|gx|3mf)$/i

/** Nome para mostrar: projeto; senão o arquivo sem extensão e sem o ponto inicial (`.1234.1.gcode`). Nunca vazio. */
export function slicedDisplayName(f: Pick<SlicedFile, 'projectName' | 'fileName'>): string {
  const project = f.projectName?.trim()
  if (project) return project
  const raw = f.fileName.trim()
  const base = raw.replace(EXT_RE, '').replace(/^\.+/, '').trim()
  return base || raw.replace(/^\.+/, '') || raw || 'Fatiado'
}

export function slicedTotalGrams(f: Pick<SlicedFile, 'materials'>): number | null {
  const values = f.materials.map((m) => m.grams).filter((g): g is number => g !== null)
  return values.length ? values.reduce((a, b) => a + b, 0) : null
}

export const THUMB_TTL_S = 3600

/** Um único `createSignedUrls` para as miniaturas; qualquer falha devolve Map vazio. */
export async function thumbUrls(files: SlicedFile[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const withThumb = files.filter((f) => f.thumbPath)
  if (!withThumb.length) return out
  try {
    const paths = withThumb.map((f) => f.thumbPath as string)
    const { data, error } = await supabase.storage.from('sliced-files').createSignedUrls(paths, THUMB_TTL_S)
    if (error || !data) return out
    const byPath = new Map<string, string>()
    for (const d of data) if (d.path && d.signedUrl && !d.error) byPath.set(d.path, d.signedUrl)
    for (const f of withThumb) {
      const url = byPath.get(f.thumbPath as string)
      if (url) out.set(f.id, url)
    }
  } catch {
    return new Map()
  }
  return out
}

function extensionOf(name: string): string {
  const m = /\.gcode\.3mf$|\.[A-Za-z0-9]+$/i.exec(name)
  return m ? m[0] : ''
}

/** Baixa o arquivo; o nome sai do nome do projeto + extensão original. */
export async function downloadSlicedFile(f: SlicedFile): Promise<File> {
  try {
    const { data, error } = await supabase.storage.from('sliced-files').download(f.storagePath)
    if (error || !data) throw error ?? new Error('Arquivo vazio')
    const ext = extensionOf(f.storagePath) || extensionOf(f.fileName)
    return new File([data], slicedDisplayName(f) + ext)
  } catch (e) {
    throw classifySlicedError(e)
  }
}
