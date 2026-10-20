import { expect, test } from 'vitest'
import { normalizeSupabaseUrl } from './supabaseUrl'

test('mantém só a origem da URL', () => {
  expect(normalizeSupabaseUrl('https://abc.supabase.co')).toBe('https://abc.supabase.co')
  expect(normalizeSupabaseUrl('https://abc.supabase.co/')).toBe('https://abc.supabase.co')
  expect(normalizeSupabaseUrl(' https://abc.supabase.co/rest/v1/ ')).toBe('https://abc.supabase.co')
  expect(normalizeSupabaseUrl('http://localhost:54321/')).toBe('http://localhost:54321')
})

test('sem valor usa o Supabase local', () => {
  expect(normalizeSupabaseUrl(undefined)).toBe('http://localhost:54321')
  expect(normalizeSupabaseUrl('  ')).toBe('http://localhost:54321')
})
