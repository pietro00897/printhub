import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import { SlicedStates } from './SlicedStates'

const r = (status: Parameters<typeof SlicedStates>[0]['status'], error: string | null = null, reload = vi.fn()) => {
  render(<MemoryRouter><SlicedStates status={status} error={error} reload={reload} /></MemoryRouter>)
  return reload
}

test('loading: esqueleto escondido e status para leitor de tela', () => {
  const { container } = render(<SlicedStates status="loading" error={null} reload={vi.fn()} />)
  expect(screen.getByRole('status')).toHaveTextContent('Carregando fatiados…')
  expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThanOrEqual(3)
  expect(screen.queryByRole('button')).toBeNull()
})

test('empty com Atualizar', () => {
  const reload = r('empty')
  expect(screen.getByText(/Nenhum fatiado ainda\. Eles aparecem aqui sozinhos quando o agente novo está rodando no notebook: é só fatiar no Flash Studio ou no OrcaSlicer\./)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }))
  expect(reload).toHaveBeenCalled()
})

test('offline', () => {
  const reload = r('offline')
  expect(screen.getByRole('status')).toHaveTextContent('Sem internet. Os fatiados ficam na nuvem: a lista volta sozinha quando a conexão voltar.')
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(reload).toHaveBeenCalled()
})

test('error mostra a mensagem do hook', () => {
  const reload = r('error', 'A nuvem não está disponível agora. Tente de novo em instantes.')
  expect(screen.getByRole('alert')).toHaveTextContent('A nuvem não está disponível agora. Tente de novo em instantes.')
  fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  expect(reload).toHaveBeenCalled()
})

test('error sem mensagem usa texto padrao', () => {
  r('error')
  expect(screen.getByRole('alert')).toHaveTextContent('Não consegui carregar os fatiados.')
})

test('signed-out com link para Config', () => {
  r('signed-out')
  expect(screen.getByText(/Entre na sua conta para ver os fatiados\. Saia e entre de novo em/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Config' })).toHaveAttribute('href', '/config')
})

test('ready nao renderiza nada', () => {
  const { container } = render(<SlicedStates status="ready" error={null} reload={vi.fn()} />)
  expect(container).toBeEmptyDOMElement()
})

test('vazio curto para o seletor', () => {
  render(<SlicedStates status="empty" error={null} reload={vi.fn()} short />)
  expect(screen.getByText('Nenhum fatiado ainda. Eles aparecem aqui quando o agente novo está rodando no notebook.')).toBeInTheDocument()
})
