import { createClient } from 'jsr:@supabase/supabase-js@2'
import { type AlertRow, handleAiAction } from '../_shared/ai/action.ts'

const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false },
})

Deno.serve((req) =>
  handleAiAction(req, {
    async findAlert(id) {
      const { data, error } = await db
        .from('ai_alerts')
        .select('id, owner_id, printer_id, file_name, status, created_at, action_token_hash')
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      if (!data) return null
      return {
        id: data.id,
        ownerId: data.owner_id,
        printerId: data.printer_id,
        fileName: data.file_name,
        status: data.status,
        createdAt: data.created_at,
        actionTokenHash: data.action_token_hash,
      } satisfies AlertRow
    },
    async markAlert(id, patch, expect) {
      let q = db
        .from('ai_alerts')
        .update({
          status: patch.status,
          resolved_at: patch.resolvedAt ?? null,
          resolved_by: patch.resolvedBy ?? null,
          action_token_hash: patch.actionTokenHash,
        })
        .eq('id', id)
        .eq('status', expect.status)
      q = expect.actionTokenHash === null ? q.is('action_token_hash', null) : q.eq('action_token_hash', expect.actionTokenHash)
      const { data, error } = await q.select('id')
      if (error) throw error
      return (data?.length ?? 0) > 0
    },
    async createPauseJob(ownerId, printerId, fileName) {
      const { error } = await db.from('jobs').insert({
        owner_id: ownerId,
        kind: 'printer',
        requires: `printer:${printerId}`,
        payload: fileName ? { action: 'pause', printerId, fileName } : { action: 'pause', printerId },
      })
      if (error) throw error
    },
    now: () => new Date(),
  })
)
