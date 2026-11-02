import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { DurationInput } from './DurationInput'

const setup = (value: string, label?: string) =>
  render(<DurationInput label={label} value={value} onChange={() => {}} />)

test('rótulo com exemplo, placeholder e ajuda quando vazio', () => {
  setup('')
  const input = screen.getByRole('textbox')
  expect(screen.getByText('Tempo de impressão (ex.: 4h20)')).toBeInTheDocument()
  expect(input).toHaveAttribute('placeholder', '4h20')
  expect(input).toHaveAttribute('autocomplete', 'off')
  expect(input).not.toHaveAttribute('aria-invalid')
  expect(input).toHaveAccessibleDescription('Também vale 37min ou 1:22')
})

test('usa o rótulo recebido', () => {
  setup('', 'Tempo da peça')
  expect(screen.getByText('Tempo da peça (ex.: 4h20)')).toBeInTheDocument()
})

test('37min vira = 0h37', () => {
  setup('37min')
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription('= 0h37')
})

test('82min vira = 1h22', () => {
  setup('82min')
  expect(screen.getByRole('textbox')).toHaveAccessibleDescription('= 1h22')
})

test('texto inválido mostra erro', () => {
  setup('abc')
  const input = screen.getByRole('textbox')
  expect(input).toHaveAttribute('aria-invalid', 'true')
  const msg = screen.getByText('Não entendi. Use 4h20, 37min ou 1:22.')
  expect(msg).toHaveClass('text-red-600')
})

test("item estimado marca a origem na ajuda", () => {
  render(<DurationInput value="4h32" estimated onChange={() => {}} />)
  expect(screen.getByText("= 4h32 (estimado)")).toBeInTheDocument()
})
