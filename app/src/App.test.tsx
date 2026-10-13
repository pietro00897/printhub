import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

vi.mock('./cloud/supabase', () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  },
}))

test('sem sessão mostra a tela de login', async () => {
  const { default: App } = await import('./App')
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument()
})
