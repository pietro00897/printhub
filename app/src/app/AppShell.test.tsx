import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test } from 'vitest'
import { AppShell } from './AppShell'

test('mostra a navegação principal e o status de sync', () => {
  render(<MemoryRouter><AppShell syncLabel="Sincronizado" /></MemoryRouter>)
  const nav = screen.getByRole('navigation', { name: 'Principal' })
  for (const name of ['Orçamento', 'Orçamentos', 'Projetos', 'Estoque', 'Impressoras', 'Config']) {
    expect(nav).toContainElement(screen.getByRole('link', { name }))
  }
  expect(screen.getAllByRole('status').map((e) => e.textContent)).toContain('Sincronizado')
})
