// Traduz o erro do Supabase Auth numa mensagem que diz o que fazer.
export function loginErrorMessage(err: unknown): string {
  const e = err as { message?: string; code?: string; status?: number } | null
  const msg = (e?.message ?? '').toLowerCase()
  const code = e?.code ?? ''
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'E-mail ainda não confirmado. No Supabase, confirme o usuário (Authentication → Users) ou recrie-o com "Auto Confirm User".'
  }
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos.'
  }
  if (msg.includes('invalid path')) {
    return 'URL do Supabase errada. No app/.env.local use só https://SEU-PROJETO.supabase.co, sem nada depois.'
  }
  if (msg.includes('invalid api key') || msg.includes('no api key') || e?.status === 401) {
    return 'Chave do Supabase inválida. Confira VITE_SUPABASE_ANON_KEY no app/.env.local.'
  }
  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('fetch')) {
    return 'Sem conexão com o servidor. Confira a internet e a VITE_SUPABASE_URL no app/.env.local.'
  }
  return `Não foi possível entrar: ${e?.message ?? 'erro desconhecido'}`
}
