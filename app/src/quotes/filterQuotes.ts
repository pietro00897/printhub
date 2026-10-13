import type { Quote } from '../domain/types'

export function filterQuotes(quotes: Quote[], term: string): Quote[] {
  const t = term.trim().toLowerCase()
  return quotes
    .filter((q) => !t || q.customer.toLowerCase().includes(t) || q.description.toLowerCase().includes(t))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
