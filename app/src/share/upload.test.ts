import type { SupabaseClient } from '@supabase/supabase-js'
import { expect, test, vi } from 'vitest'
import { uploadQuotePdf } from './upload'

test('envia para <uid>/<token>.pdf e retorna a URL pública com versão', async () => {
  const upload = vi.fn().mockResolvedValue({ error: null })
  const getPublicUrl = vi.fn().mockReturnValue({ data: { publicUrl: 'https://cdn/u1/t1.pdf' } })
  const client = { storage: { from: vi.fn().mockReturnValue({ upload, getPublicUrl }) } } as unknown as SupabaseClient
  const blob = new Blob(['%PDF'], { type: 'application/pdf' })
  expect(await uploadQuotePdf(client, 'u1', 't1', blob, () => 123)).toBe('https://cdn/u1/t1.pdf?v=123')
  expect(client.storage.from).toHaveBeenCalledWith('quote-pdfs')
  expect(upload).toHaveBeenCalledWith('u1/t1.pdf', blob, { contentType: 'application/pdf', upsert: true, cacheControl: '60' })
})

test('erro no upload é propagado', async () => {
  const upload = vi.fn().mockResolvedValue({ error: new Error('negado') })
  const client = { storage: { from: () => ({ upload, getPublicUrl: vi.fn() }) } } as unknown as SupabaseClient
  await expect(uploadQuotePdf(client, 'u1', 't1', new Blob())).rejects.toThrow('negado')
})
