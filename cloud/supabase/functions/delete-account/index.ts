import { createClient } from 'jsr:@supabase/supabase-js@2'
import { handleDeleteAccount } from '../_shared/account/handler.ts'

const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
  auth: { persistSession: false },
})

/** Percorre as pastas do bucket a partir de `prefix` (o Storage lista um nível por vez). */
async function listFiles(bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = []
  const queue = [prefix]
  while (queue.length) {
    const dir = queue.shift() as string
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await db.storage.from(bucket).list(dir, { limit: 1000, offset })
      if (error) throw error
      for (const item of data ?? []) {
        const path = `${dir}/${item.name}`
        // pastas vêm sem id
        if (item.id === null) queue.push(path)
        else out.push(path)
      }
      if (!data || data.length < 1000) break
    }
  }
  return out
}

Deno.serve((req) =>
  handleDeleteAccount(req, {
    async getUserId(authorization) {
      const token = authorization?.replace(/^Bearer\s+/i, '') ?? ''
      if (!token) return null
      const { data, error } = await db.auth.getUser(token)
      if (error || !data.user) return null
      return data.user.id
    },
    listFiles,
    async removeFiles(bucket, paths) {
      const { error } = await db.storage.from(bucket).remove(paths)
      if (error) throw error
    },
    async deleteUser(userId) {
      const { error } = await db.auth.admin.deleteUser(userId)
      if (error) throw error
    },
  })
)
