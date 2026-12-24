import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './app/AppShell'
import { LoginScreen } from './app/LoginScreen'
import { loginErrorMessage } from './app/loginError'
import { authRedirectUrl, listenForAuthRedirect, signInWithGoogle } from './app/oauth'
import { SessionContext } from './app/session'
import { SyncProvider } from './app/SyncProvider'
import { SYNC_LABELS, useSync } from './app/syncContext'
import { useSession } from './app/useSession'
import { supabase } from './cloud/supabase'
import { ClientsScreen } from './clients/ClientsScreen'
import { db } from './db/db'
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
    <AppShell
      syncLabel={SYNC_LABELS[status]}
      syncStatus={status}
      sendFeedback={(input: FeedbackInput) => sendFeedback(supabase, userId, input)}
    />
  )
}

export default function App() {
  const session = useSession(supabase)
  const [authError, setAuthError] = useState<string | null>(null)
  useEffect(() => {
    void ensureSeeds(db)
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
        signInWithGoogle={async () => {
          setAuthError(null)
          await signInWithGoogle(supabase)
        }}
      />
    )
  }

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
                void supabase.auth.signOut()
              }} changePassword={changePassword} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      </SyncProvider>
    </SessionContext.Provider>
  )
}
