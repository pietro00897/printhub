import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'

const LAST_USER_KEY = 'printhub:lastUser'

interface LastUser {
  id: string
  email?: string
}

function readLastUser(): LastUser | null {
  try {
    const raw = localStorage.getItem(LAST_USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as LastUser
    return typeof parsed?.id === 'string' ? parsed : null
  } catch {
    return null
  }
}

function writeLastUser(user: LastUser | null) {
  try {
    if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify({ id: user.id, email: user.email }))
    else localStorage.removeItem(LAST_USER_KEY)
  } catch {
    // storage indisponível: segue sem persistir
  }
}

// Sem rede, o supabase-js devolve session null com token expirado; usamos o último usuário conhecido.
function resolveSession(session: Session | null): Session | null {
  if (session) {
    writeLastUser({ id: session.user.id, email: session.user.email })
    return session
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const last = readLastUser()
    if (last) return { user: { id: last.id, email: last.email } } as unknown as Session
  }
  return null
}

export function useSession(client: SupabaseClient): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    let active = true
    const load = () =>
      client.auth
        .getSession()
        .then(({ data }) => data.session)
        .catch(() => null)
        .then((s) => {
          if (active) setSession(resolveSession(s))
        })
    void load()
    const { data } = client.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') {
        writeLastUser(null)
        setSession(null)
        return
      }
      setSession(s ? resolveSession(s) : s)
    })
    const onOnline = () => void load()
    window.addEventListener('online', onOnline)
    return () => {
      active = false
      window.removeEventListener('online', onOnline)
      data.subscription.unsubscribe()
    }
  }, [client])
  return session
}
