import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { NumberInput } from './fields'

test('ajuda fica ligada ao campo', () => {
  render(<NumberInput label="Velocidade" value={15} onChange={() => {}} help="Gramas por hora." />)
  expect(screen.getByLabelText('Velocidade')).toHaveAccessibleDescription('Gramas por hora.')
  expect(screen.getByLabelText('Velocidade')).not.toHaveAttribute('aria-invalid')
})

test('erro troca a ajuda e marca o campo inválido', () => {
  render(<NumberInput label="Velocidade" value={0} onChange={() => {}} help="Gramas por hora." error="Use um número de 1 a 200." />)
  const input = screen.getByLabelText('Velocidade')
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('Use um número de 1 a 200.')
  expect(screen.queryByText('Gramas por hora.')).toBeNull()
})

test('sem ajuda nem erro nada muda', () => {
  render(<NumberInput label="Potência" value={150} onChange={() => {}} />)
  expect(screen.getByLabelText('Potência')).not.toHaveAttribute('aria-describedby')
})
