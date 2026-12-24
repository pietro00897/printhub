import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { MoneyInput, NumberInput, TextInput } from './fields'
import { focusFirstInvalid } from './formValidity'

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

function Num({ min, max, onChange, start = 10 }: { min?: number; max?: number; onChange?: (n: number) => void; start?: number }) {
  const [v, setV] = useState(start)
  return (
    <>
      <NumberInput label="Gramas" value={v} min={min} max={max} onChange={(n) => { onChange?.(n); setV(n) }} />
      <output data-testid="usado">{v}</output>
    </>
  )
}

test('valor negativo não passa do campo com min e mostra o erro', async () => {
  const onChange = vi.fn()
  render(<Num min={0} onChange={onChange} />)
  const input = screen.getByLabelText('Gramas')
  await userEvent.clear(input)
  await userEvent.type(input, '-10')
  expect(onChange).not.toHaveBeenCalledWith(-10)
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('Use um valor a partir de 0.')
  expect(Number(screen.getByTestId('usado').textContent)).toBeGreaterThanOrEqual(0)
})

test('ao sair do campo, valor fora da faixa encosta no limite', async () => {
  render(<Num min={0} max={100} />)
  const input = screen.getByLabelText('Gramas')
  await userEvent.clear(input)
  await userEvent.type(input, '150')
  expect(input).toHaveAccessibleDescription('Use um valor de 0 a 100.')
  await userEvent.tab()
  expect(input).toHaveValue('100')
  expect(screen.getByTestId('usado')).toHaveTextContent('100')
  expect(input).not.toHaveAttribute('aria-invalid')
})

test('campo apagado fica marcado como inválido em vez de mostrar vazio como se valesse', async () => {
  render(<Num min={0} />)
  const input = screen.getByLabelText('Gramas')
  await userEvent.clear(input)
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('Preencha este campo.')
  // O foco não se perde quando o erro aparece: dá para digitar direto.
  expect(input).toHaveFocus()
  await userEvent.type(input, '7')
  expect(screen.getByTestId('usado')).toHaveTextContent('7')
  expect(input).not.toHaveAttribute('aria-invalid')
})

test('ao sair do campo mostra o valor que o formulário usou de fato', async () => {
  function Rounded() {
    const [v, setV] = useState(1)
    return <NumberInput label="Quantidade" value={v} onChange={(n) => setV(Math.max(1, Math.round(n)))} />
  }
  render(<Rounded />)
  const input = screen.getByLabelText('Quantidade')
  await userEvent.clear(input)
  await userEvent.type(input, '0')
  await userEvent.tab()
  expect(input).toHaveValue('1')
})

test('dinheiro com min não aceita negativo e volta ao limite ao sair', async () => {
  function Money() {
    const [c, setC] = useState(500)
    return <><MoneyInput label="Frete" cents={c} min={0} onChange={setC} /><output data-testid="centavos">{c}</output></>
  }
  render(<Money />)
  const input = screen.getByLabelText('Frete')
  await userEvent.clear(input)
  await userEvent.type(input, '-5')
  expect(input).toHaveAccessibleDescription('Use um valor a partir de 0.')
  expect(screen.getByTestId('centavos')).toHaveTextContent('500')
  await userEvent.tab()
  expect(input).toHaveValue('0,00')
  expect(screen.getByTestId('centavos')).toHaveTextContent('0')
})

test('focusFirstInvalid acha e foca o campo marcado', () => {
  render(<form data-testid="f"><NumberInput label="A" value={1} onChange={() => {}} /><NumberInput label="B" value={1} onChange={() => {}} error="Errado" /></form>)
  const form = screen.getByTestId('f') as HTMLFormElement
  expect(focusFirstInvalid(form)).toBe(true)
  expect(screen.getByLabelText('B')).toHaveFocus()
})

test('TextInput: ajuda e erro ficam ligados ao campo; sem eles nada muda', () => {
  const { rerender } = render(<TextInput label="Nome" value="" onChange={() => {}} help="Como aparece nas listas." error={undefined} />)
  const input = screen.getByLabelText('Nome')
  expect(input).toHaveAccessibleDescription('Como aparece nas listas.')
  expect(input).not.toHaveAttribute('aria-invalid')
  rerender(<TextInput label="Nome" value="" onChange={() => {}} help="Como aparece nas listas." error="Dê um nome." />)
  // mesmo input (não remonta): o erro troca a ajuda e marca inválido
  expect(screen.getByLabelText('Nome')).toBe(input)
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('Dê um nome.')
  rerender(<TextInput label="Outro" value="" onChange={() => {}} />)
  expect(screen.getByLabelText('Outro')).not.toHaveAttribute('aria-describedby')
})

test('MoneyInput: ajuda aparece e o erro toma o lugar dela', async () => {
  render(<MoneyInput label="Manutenção" cents={20} onChange={() => {}} help="Bico, correia." />)
  const input = screen.getByLabelText('Manutenção')
  expect(input).toHaveAccessibleDescription('Bico, correia.')
  await userEvent.clear(input)
  expect(input).toHaveAccessibleDescription('Preencha este campo.')
})
