import type { SupabaseClient } from '@supabase/supabase-js'

export async function uploadQuotePdf(client: SupabaseClient, userId: string, token: string, pdf: Blob): Promise<string> {
  const path = `${userId}/${token}.pdf`
  const bucket = client.storage.from('quote-pdfs')
  const { error } = await bucket.upload(path, pdf, { contentType: 'application/pdf', upsert: true })
  if (error) throw error
  return bucket.getPublicUrl(path).data.publicUrl
}
