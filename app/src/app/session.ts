import type { Session } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'

export const SessionContext = createContext<Session | null>(null)

export function useUserId(): string {
  const session = useContext(SessionContext)
  if (!session) throw new Error('Sem sessão ativa')
  return session.user.id
}
