import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './app/AppShell'
import { AgentModeProvider } from './app/agentMode'
import { useHasAgent } from './app/agentModeContext'
import { OnboardingProvider } from './app/onboarding/OnboardingProvider'
import { LoginScreen } from './app/LoginScreen'
import { loginErrorMessage } from './app/loginError'
import { authRedirectUrl, listenForAuthRedirect, showAppleSignIn, signInWithApple, signInWithGoogle } from './app/oauth'
import { SessionContext } from './app/session'
import { SyncProvider } from './app/SyncProvider'
import { SYNC_LABELS, useSync } from './app/syncContext'
import { useSession } from './app/useSession'
import { supabase } from './cloud/supabase'
import { ClientsScreen } from './clients/ClientsScreen'
import { db } from './db/db'
import { claimLocalData, wipeLocalData } from './db/accountGuard'
import { claimDrafts, clearAllDrafts } from './draft/drafts'
import { ensureSeeds } from './db/seeds'
import { PrinterDetail } from './printers/PrinterDetail'
import { PrintersScreen } from './printers/PrintersScreen'
import { ProjectScreen } from './project/ProjectScreen'
import { ProjectsScreen } from './projects/ProjectsScreen'
import { QuickQuoteScreen } from './quote/QuickQuoteScreen'
import { QuotesScreen } from './quotes/QuotesScreen'
import { SlicedScreen } from './sliced/SlicedScreen'
import { SettingsScreen } from './settings/SettingsScreen'
import { SpoolScreen } from './stock/SpoolScreen'
import { StockImportScreen } from './stock/StockImportScreen'
import { StockScreen } from './stock/StockScreen'
import { createSupabaseRemote } from './sync/supabaseRemote'
import { flushFeedbackOutbox, sendFeedback, type FeedbackInput } from './feedback/feedbackClient'

const remote = createSupabaseRemote(supabase)

async function changePassword(password: string) {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw error
}

/** Exclui a conta na nuvem, limpa este aparelho e sai. */
async function deleteAccount() {
  const { error } = await supabase.functions.invoke('delete-account', { body: { confirm: 'EXCLUIR' } })
  if (error) throw new Error('Não foi possível excluir a conta agora. Confira a internet e tente de novo.')
  await wipeLocalData(db)
  clearAllDrafts()
  try {
    localStorage.removeItem('printhub:lastUser')
  } catch {
    // armazenamento indisponível
  }
  // a conta já não existe no servidor: só encerra a sessão local
  await supabase.auth.signOut({ scope: 'local' })
}

function ShellWithSync({ userId }: { userId: string }) {
  const { status } = useSync()
  // Relatos guardados sem internet vão quando o app abre ou a conexão volta.
  useEffect(() => {
    const flush = () => void flushFeedbackOutbox(supabase, userId).catch(() => {})
    flush()
    window.addEventListener('online', flush)
    return () => window.removeEventListener('online', flush)
  }, [userId])
  return (
    <AgentModeProvider userId={userId}>
      <OnboardingProvider>
        <ShellForMode userId={userId} status={status} />
      </OnboardingProvider>
    </AgentModeProvider>
  )
}

function ShellForMode({ userId, status }: { userId: string; status: ReturnType<typeof useSync>['status'] }) {
  const hasAgent = useHasAgent()
  return (
    <AppShell
      syncLabel={SYNC_LABELS[status]}
      syncStatus={status}
      simple={!hasAgent}
      sendFeedback={(input: FeedbackInput) => sendFeedback(supabase, userId, input)}
    />
  )
}

export default function App() {
  const session = useSession(supabase)
  const [authError, setAuthError] = useState<string | null>(null)
  // Dono dos dados guardados neste aparelho; só sincroniza depois de conferir (troca de conta limpa tudo).
  const [readyFor, setReadyFor] = useState<string | null>(null)
  const userId = session?.user.id ?? null
  useEffect(() => {
    if (!userId) return
    let active = true
    void claimLocalData(db, userId)
      .catch((e) => console.error('Falha ao conferir o dono dos dados locais', e))
      .finally(() => {
        if (active) setReadyFor(userId)
      })
    return () => {
      active = false
    }
  }, [userId])
  useEffect(() => {
    void ensureSeeds(db).catch((e) => console.error('Falha ao criar dados de exemplo', e))
  }, [])
  // Link de "Esqueci a senha": a pessoa entra pela recuperação e vai direto criar a senha nova.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') window.location.hash = '#/config?senha=nova'
    })
    return () => data.subscription.unsubscribe()
  }, [])
  // Volta do login com Google (ou do link de confirmação de e-mail) no app instalado.
  useEffect(() => {
    let stop: (() => void) | undefined
    let active = true
    void listenForAuthRedirect(supabase, (err) => setAuthError(loginErrorMessage(err))).then((fn) => {
      if (active) stop = fn
      else fn()
    })
    return () => {
      active = false
      stop?.()
    }
  }, [])

  if (session === undefined) return <p className="p-6">Carregando…</p>
  if (!session) {
    return (
      <LoginScreen
        initialError={authError}
        signIn={async (email, password) => {
          const { error } = await supabase.auth.signInWithPassword({ email, password })
          if (error) throw error
        }}
        signUp={async (email, password) => {
          const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: authRedirectUrl() } })
          if (error) throw error
          return data.session ? 'signed-in' : 'confirm-email'
        }}
        resetPassword={async (email) => {
          const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: authRedirectUrl() })
          if (error) throw error
        }}
        resendConfirmation={async (email) => {
          const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: authRedirectUrl() } })
          if (error) throw error
        }}
        signInWithApple={showAppleSignIn() ? async () => {
          setAuthError(null)
          await signInWithApple(supabase)
        } : undefined}
        signInWithGoogle={async () => {
          setAuthError(null)
          await signInWithGoogle(supabase)
        }}
      />
    )
  }

  if (readyFor !== session.user.id) return <p className="p-6">Carregando…</p>

  claimDrafts(session.user.id) // rascunhos de outra conta neste aparelho somem

  return (
    <SessionContext.Provider value={session}>
      <SyncProvider remote={remote}>
        <HashRouter>
          <Routes>
            <Route element={<ShellWithSync userId={session.user.id} />}>
              <Route index element={<QuickQuoteScreen />} />
              <Route path="orcamento/:id" element={<QuickQuoteScreen />} />
              <Route path="orcamentos" element={<QuotesScreen />} />
              <Route path="fatiados" element={<SlicedScreen />} />
              <Route path="projetos" element={<ProjectsScreen />} />
              <Route path="projeto/:id" element={<ProjectScreen />} />
              <Route path="clientes" element={<ClientsScreen />} />
              <Route path="impressoras" element={<PrintersScreen />} />
              <Route path="impressora/:id" element={<PrinterDetail />} />
              <Route path="estoque" element={<StockScreen />} />
              <Route path="estoque/lancar" element={<StockImportScreen />} />
              <Route path="rolo/:id" element={<SpoolScreen />} />
              <Route path="filamentos" element={<Navigate to="/estoque?aba=catalogo" replace />} />
              <Route path="config" element={<SettingsScreen onLogout={() => {
                clearAllDrafts()
                setAuthError(null) // erro antigo do Google não volta na tela de login
                // só neste aparelho: sair no celular não derruba o PC
                void supabase.auth.signOut({ scope: 'local' })
              }} changePassword={changePassword} deleteAccount={deleteAccount} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </SyncProvider>
    </SessionContext.Provider>
  )
}
