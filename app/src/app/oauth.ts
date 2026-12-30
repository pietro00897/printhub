import { Capacitor } from '@capacitor/core'
import type { SupabaseClient } from '@supabase/supabase-js'
import { openExternal } from '../platform/openExternal'
import { isTauri } from '../platform/platform'

/**
 * Endereço de volta do login no Windows e no Android. O Google não deixa entrar por dentro de um
 * WebView, então o login abre no navegador do sistema e volta para o app por este link.
 * Precisa estar em Authentication → URL Configuration → Redirect URLs no Supabase.
 */
export const NATIVE_REDIRECT = 'com.pietro.printhub://login-callback'

type AuthClient = Pick<SupabaseClient, 'auth'>

export function isNativeApp(): boolean {
  return isTauri() || Capacitor.isNativePlatform()
}

/** Para onde o Supabase manda de volta depois do Google ou do link de confirmação de e-mail. */
export function authRedirectUrl(): string {
  if (isNativeApp()) return NATIVE_REDIRECT
  return `${window.location.origin}${window.location.pathname}`
}

export type OAuthProvider = 'google' | 'apple'

const PROVIDER_NAME: Record<OAuthProvider, string> = { google: 'Google', apple: 'Apple' }

/** Login pelo navegador do sistema (Google não deixa entrar por dentro de um WebView; Apple segue o mesmo caminho). */
export async function signInWithProvider(client: AuthClient, provider: OAuthProvider): Promise<void> {
  if (!isNativeApp()) {
    const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: authRedirectUrl() } })
    if (error) throw error
    return
  }
  const { data, error } = await client.auth.signInWithOAuth({
    provider,
    options: { redirectTo: NATIVE_REDIRECT, skipBrowserRedirect: true },
  })
  if (error) throw error
  if (!data?.url) throw new Error(`Não foi possível abrir o login com ${PROVIDER_NAME[provider]}.`)
  await openExternal(data.url)
}

export const signInWithGoogle = (client: AuthClient) => signInWithProvider(client, 'google')
export const signInWithApple = (client: AuthClient) => signInWithProvider(client, 'apple')

/**
 * "Entrar com a Apple" aparece só no iPhone (a App Store exige quando há login do Google).
 * Na versão web ficaria dependendo da conta paga de desenvolvedor da Apple, então o site mostra
 * Google e e-mail. No Android e no Windows fica só o Google, que é o que quem usa esses aparelhos tem.
 */
export function showAppleSignIn(): boolean {
  return Capacitor.getPlatform() === 'ios'
}

const handledCodes = new Set<string>()

/** Lê o retorno do navegador (`com.pietro.printhub://login-callback?code=…`) e abre a sessão. */
export async function completeAuthRedirect(client: AuthClient, url: string): Promise<boolean> {
  if (!url.startsWith(NATIVE_REDIRECT)) return false
  const parsed = new URL(url)
  const params = new URLSearchParams(parsed.search.length > 1 ? parsed.search : parsed.hash.replace(/^#/, ''))
  const failure = params.get('error_description') ?? params.get('error')
  if (failure) throw new Error(failure)
  const code = params.get('code')
  if (!code || handledCodes.has(code)) return false
  handledCodes.add(code)
  const { error } = await client.auth.exchangeCodeForSession(code)
  if (error) throw error
  return true
}

/** Escuta o link de volta do login no app instalado. Devolve a função que para de escutar. */
export async function listenForAuthRedirect(client: AuthClient, onError: (err: unknown) => void): Promise<() => void> {
  const handle = (url: string) => void completeAuthRedirect(client, url).catch(onError)
  if (isTauri()) {
    const { getCurrent, onOpenUrl } = await import('@tauri-apps/plugin-deep-link')
    const start = await getCurrent().catch(() => null)
    start?.forEach(handle)
    return await onOpenUrl((urls) => urls.forEach(handle))
  }
  if (Capacitor.isNativePlatform()) {
    const { App } = await import('@capacitor/app')
    const launch = await App.getLaunchUrl().catch(() => undefined)
    if (launch?.url) handle(launch.url)
    const sub = await App.addListener('appUrlOpen', (e) => handle(e.url))
    return () => void sub.remove()
  }
  return () => {}
}

export function resetOauthForTest(): void {
  handledCodes.clear()
}
