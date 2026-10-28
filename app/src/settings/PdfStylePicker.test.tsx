import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { PdfStylePicker } from './PdfStylePicker'

test('renderiza 4 botões com os nomes dos estilos', () => {
  render(<PdfStylePicker value="placa" onChange={() => {}} />)
  for (const name of ['Placa', 'Claro', 'Vitrine', 'Compacto']) {
    expect(screen.getByRole('button', { name: new RegExp(name) })).toBeInTheDocument()
  }
  expect(screen.getAllByRole('button')).toHaveLength(4)
})

test('o estilo atual tem aria-pressed e mostra Padrão', () => {
  render(<PdfStylePicker value="claro" onChange={() => {}} />)
  expect(screen.getByRole('button', { name: /Claro/ })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: /Placa/ })).toHaveAttribute('aria-pressed', 'false')
  expect(screen.getByText('Padrão')).toBeInTheDocument()
})

test('clicar em Vitrine chama onChange', async () => {
  const onChange = vi.fn()
  render(<PdfStylePicker value="placa" onChange={onChange} />)
  await userEvent.click(screen.getByRole('button', { name: /Vitrine/ }))
  expect(onChange).toHaveBeenCalledWith('vitrine')
})

test('explica que orçamentos sem imagem usam o Placa', () => {
  render(<PdfStylePicker value="placa" onChange={() => {}} />)
  expect(screen.getByText('Orçamentos sem imagem usam sempre o estilo Placa.')).toBeInTheDocument()
})
