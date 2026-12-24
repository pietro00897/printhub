// Exclusão de conta pedida de dentro do app (exigência da Google Play e da App Store).
// Apaga os arquivos da pessoa em todos os buckets e depois a conta; as tabelas somem junto
// (todas têm owner_id com on delete cascade).

/** Buckets com arquivos em `<uid>/...`. */
export const USER_BUCKETS = ['quote-pdfs', 'job-files', 'cams', 'sliced-files'] as const
export const CONFIRM_WORD = 'EXCLUIR'

export interface DeleteAccountDeps {
  /** Valida o JWT do cabeçalho Authorization e devolve o id da conta (ou null). */
  getUserId(authorization: string | null): Promise<string | null>
  /** Lista os caminhos (relativos ao bucket) de todos os arquivos dentro de `prefix`, em qualquer profundidade. */
  listFiles(bucket: string, prefix: string): Promise<string[]>
  removeFiles(bucket: string, paths: string[]): Promise<void>
  deleteUser(userId: string): Promise<void>
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BATCH = 100

export async function handleDeleteAccount(req: Request, deps: DeleteAccountDeps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method-not-allowed' }, 405)

  const userId = await deps.getUserId(req.headers.get('authorization')).catch(() => null)
  if (!userId || !UUID.test(userId)) return json({ error: 'unauthorized' }, 401)

  const raw = await req.text().catch(() => '')
  if (raw.length > 1024) return json({ error: 'invalid-body' }, 400)
  let body: { confirm?: unknown } | null = null
  try {
    body = JSON.parse(raw)
  } catch {
    body = null
  }
  if (!body || body.confirm !== CONFIRM_WORD) return json({ error: 'confirm-required' }, 400)

  try {
    for (const bucket of USER_BUCKETS) {
      const paths = (await deps.listFiles(bucket, userId)).filter((p) => p.startsWith(`${userId}/`))
      for (let i = 0; i < paths.length; i += BATCH) await deps.removeFiles(bucket, paths.slice(i, i + BATCH))
    }
    await deps.deleteUser(userId)
  } catch {
    return json({ error: 'delete-failed' }, 500)
  }
  return json({ ok: true })
}
