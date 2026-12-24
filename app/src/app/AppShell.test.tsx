import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import type { PrintHistory } from '../domain/types'

const m = vi.hoisted(() => ({ pending: [] as unknown[], open: [] as unknown[] }))
vi.mock('../printers/useAiAlerts', () => ({ useAiAlerts: () => ({ alerts: m.open, open: m.open }) }))
vi.mock('../printers/usePendingDeductions', () => ({ usePendingDeductions: () => m.pending }))

import { AppShell } from './AppShell'

test('mostra a navegação principal e o status de sync', () => {
  render(<MemoryRouter><AppShell syncLabel="Sincronizado" /></MemoryRouter>)
  const nav = screen.getByRole('navigation', { name: 'Principal' })
  for (const name of ['Orçamento', 'Orçamentos', 'Projetos', 'Clientes', 'Estoque', 'Impressoras', 'Config']) {
    expect(nav).toContainElement(screen.getByRole('link', { name }))
  }
  expect(screen.getAllByRole('status').map((e) => e.textContent)).toContain('Sincronizado')
})

test('"Fatiados" fica depois de "Orçamentos" no trilho e não aparece na barra do celular', () => {
  render(<MemoryRouter><AppShell /></MemoryRouter>)
  const link = screen.getByRole('link', { name: 'Fatiados' })
  expect(link).toHaveAttribute('href', '/fatiados')
  expect(link.closest('li')).toHaveClass('max-md:hidden')
  const items = screen.getAllByRole('link').map((l) => l.textContent)
  expect(items.indexOf('Fatiados')).toBe(items.indexOf('Orçamentos') + 1)
  // os outros 7 continuam visíveis na barra de baixo
  expect(screen.getAllByRole('link').filter((l) => !l.closest('li')?.classList.contains('max-md:hidden'))).toHaveLength(7)
})

test('na barra do celular cada item é só ícone: o nome fica no aria-label e no title', () => {
  render(<MemoryRouter><AppShell /></MemoryRouter>)
  for (const name of ['Orçamento', 'Orçamentos', 'Projetos', 'Clientes', 'Estoque', 'Impressoras', 'Config']) {
    const link = screen.getByRole('link', { name })
    expect(link).toHaveAttribute('title', name)
    expect(link.querySelector('span')).toHaveClass('max-md:hidden')
  }
})

test('badge na aba Impressoras conta as baixas pendentes', () => {
  m.pending = [{ id: 'a' }, { id: 'b' }] as PrintHistory[]
  render(<MemoryRouter><AppShell /></MemoryRouter>)
  expect(screen.getByLabelText('2 impressão(ões) para dar baixa')).toHaveTextContent('2')
  m.pending = []
})

test('badge soma os alertas da IA abertos', () => {
  m.pending = [{ id: 'a' }] as PrintHistory[]
  m.open = [{ id: 'x' }, { id: 'y' }]
  render(<MemoryRouter><AppShell /></MemoryRouter>)
  expect(screen.getByLabelText('3 item(ns) pendente(s) nas impressoras')).toHaveTextContent('3')
  m.pending = []
  m.open = []
})

test('atalho "Reportar problema" aparece quando o app passa o envio', () => {
  const { unmount } = render(<MemoryRouter><AppShell /></MemoryRouter>)
  expect(screen.queryByRole('button', { name: 'Reportar problema' })).toBeNull()
  unmount()
  render(<MemoryRouter><AppShell sendFeedback={vi.fn()} /></MemoryRouter>)
  // um no trilho do PC e outro no topo da tela do celular
  expect(screen.getAllByRole('button', { name: 'Reportar problema' })).toHaveLength(2)
})
