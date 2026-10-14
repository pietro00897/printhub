import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import type { PrintHistory } from '../domain/types'

const m = vi.hoisted(() => ({ pending: [] as unknown[] }))
vi.mock('../printers/usePendingDeductions', () => ({ usePendingDeductions: () => m.pending }))

import { AppShell } from './AppShell'

test('mostra a navegação principal e o status de sync', () => {
  render(<MemoryRouter><AppShell syncLabel="Sincronizado" /></MemoryRouter>)
  const nav = screen.getByRole('navigation', { name: 'Principal' })
  for (const name of ['Orçamento', 'Orçamentos', 'Projetos', 'Estoque', 'Impressoras', 'Config']) {
    expect(nav).toContainElement(screen.getByRole('link', { name }))
  }
  expect(screen.getAllByRole('status').map((e) => e.textContent)).toContain('Sincronizado')
})

test('badge na aba Impressoras conta as baixas pendentes', () => {
  m.pending = [{ id: 'a' }, { id: 'b' }] as PrintHistory[]
  render(<MemoryRouter><AppShell /></MemoryRouter>)
  expect(screen.getByLabelText('2 impressão(ões) para dar baixa')).toHaveTextContent('2')
  m.pending = []
})
