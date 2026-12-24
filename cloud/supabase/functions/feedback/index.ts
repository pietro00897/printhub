import { createClient } from 'jsr:@supabase/supabase-js@2'
import { type FeedbackNotice, handleFeedback } from '../_shared/feedback/handler.ts'

// Service role só aqui dentro: confere o login de quem manda, conta o limite e grava com o owner_id dessa conta.
const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false },
})

// Aviso pelo ntfy: o tópico fica nos secrets do Supabase, nunca no código nem no app.
const ntfyServer = (Deno.env.get('FEEDBACK_NTFY_SERVER') ?? 'https://ntfy.sh').replace(/\/+$/, '')
const ntfyTopic = Deno.env.get('FEEDBACK_NTFY_TOPIC') ?? ''
const ntfyToken = Deno.env.get('FEEDBACK_NTFY_TOKEN') ?? ''

async function notify(n: FeedbackNotice): Promise<void> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (ntfyToken) headers.authorization = `Bearer ${ntfyToken}`
  const res = await fetch(ntfyServer, {
    method: 'POST',
    headers,
    body: JSON.stringify({ topic: ntfyTopic, title: n.title, message: n.message, tags: n.tags, priority: 4 }),
    signal: AbortSignal.timeout(5000),
  })
  await res.body?.cancel()
  if (!res.ok) throw new Error(`ntfy ${res.status}`)
}

Deno.serve((req) =>
  handleFeedback(req, {
    async getUserId(authorization) {
      const token = authorization?.replace(/^Bearer\s+/i, '') ?? ''
      if (!token) return null
      const { data, error } = await db.auth.getUser(token)
      if (error || !data.user) return null
      return data.user.id
    },
    async countRecent(ownerId, sinceIso) {
      const { count, error } = await db
        .from('feedback')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', ownerId)
        .gte('created_at', sinceIso)
      if (error) throw error
      return count ?? 0
    },
    async insert(row) {
      const { data, error } = await db.from('feedback').insert(row).select('id').single()
      if (error) throw error
      return data.id as string
    },
    notify: ntfyTopic ? notify : undefined,
    now: () => new Date(),
  })
)
