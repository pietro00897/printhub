import { friendlyError } from '../cloud/friendlyError'

// Traduz o erro do Supabase Auth numa mensagem que diz o que fazer.
export function loginErrorMessage(err: unknown): string {
  const e = err as { message?: string; code?: string; status?: number } | null
  const msg = (e?.message ?? '').toLowerCase()
  const code = e?.code ?? ''
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'E-mail ainda não confirmado. Abra o link que mandamos para o seu e-mail e depois entre de novo.'
  }
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos. Se você criou a conta com o Google, use "Continuar com Google".'
  }
  if (code === 'user_already_exists' || msg.includes('already registered')) {
    return 'Já existe uma conta com esse e-mail. Entre com a senha ou com o Google.'
  }
  if (code === 'weak_password' || msg.includes('password should')) {
    return 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.'
  }
  if (code === 'signup_disabled' || msg.includes('signups not allowed')) {
    return 'O cadastro de novas contas está desligado neste servidor.'
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || e?.status === 429) {
    return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.'
  }
  if (msg.includes('code verifier') || code === 'flow_state_not_found' || code === 'bad_code_verifier') {
    return 'O link abriu num aparelho ou navegador diferente. Se era a confirmação do e-mail, ela já valeu: entre com seu e-mail e senha.'
  }
  if (msg.includes('provider is not enabled') || (code === 'validation_failed' && msg.includes('provider'))) {
    return 'O login com Google ainda não está ligado neste servidor.'
  }
  if (msg.includes('invalid path')) {
    return 'Endereço do servidor errado nesta versão do app. Avise quem cuida do PrintHub.'
  }
  if (msg.includes('invalid api key') || msg.includes('no api key') || e?.status === 401) {
    return 'Chave do servidor inválida nesta versão do app. Avise quem cuida do PrintHub.'
  }
  if (msg.includes('failed to fetch') || msg.includes('network') || msg.includes('fetch')) {
    return 'Sem conexão com o servidor. Confira a internet e tente de novo.'
  }
  // Resto: o tradutor comum (sessão, permissão, códigos do Auth); inglês desconhecido vira frase genérica.
  return friendlyError(err, { fallback: 'Não foi possível entrar agora. Tente de novo em instantes.' })
}
