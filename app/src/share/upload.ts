import type { SupabaseClient } from '@supabase/supabase-js'

export async function uploadQuotePdf(client: SupabaseClient, userId: string, token: string, pdf: Blob, now: () => number = Date.now): Promise<string> {
  const path = `${userId}/${token}.pdf`
  const bucket = client.storage.from('quote-pdfs')
  const { error } = await bucket.upload(path, pdf, { contentType: 'application/pdf', upsert: true, cacheControl: '60' })
  if (error) throw error
  // O caminho é sempre o mesmo: o ?v= faz a CDN e o WhatsApp buscarem a versão nova.
  return `${bucket.getPublicUrl(path).data.publicUrl}?v=${now()}`
}
