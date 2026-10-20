// Aceita a URL colada com espaços, barra final ou caminho da API (/rest/v1, /auth/v1...): o cliente quer só a origem.
export function normalizeSupabaseUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim()
  if (!value) return 'http://localhost:54321'
  try {
    return new URL(value).origin
  } catch {
    return value.replace(/\/+$/, '')
  }
}
