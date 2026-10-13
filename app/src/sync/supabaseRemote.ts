import type { SupabaseClient } from '@supabase/supabase-js'
import type { RemoteRecord, RemoteStore } from './types'

export function createSupabaseRemote(client: SupabaseClient): RemoteStore {
  return {
    async push(items) {
      if (!items.length) return
      const { error } = await client.rpc('push_records', { items })
      if (error) throw error
    },
    async pullSince(cursor, limit) {
      let query = client
        .from('records')
        .select('kind,id,data,updated_at,deleted,synced_at')
        .order('synced_at', { ascending: true })
        .limit(limit)
      if (cursor) query = query.gt('synced_at', cursor)
      const { data, error } = await query
      if (error) throw error
      return (data ?? []) as RemoteRecord[]
    },
  }
}
