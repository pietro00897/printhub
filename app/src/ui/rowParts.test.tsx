import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { QuantityInput } from './rowParts'

test('QuantityInput repassa invalid e describedBy', () => {
  render(<QuantityInput label="Qtd" value={3} disabled={false} invalid describedBy="e1" onChange={() => {}} />)
  const el = screen.getByLabelText('Qtd')
  expect(el).toHaveAttribute('aria-invalid', 'true')
  expect(el).toHaveAttribute('aria-describedby', 'e1')
})

test('QuantityInput sem erro não marca aria-invalid', () => {
  render(<QuantityInput label="Qtd" value={3} disabled={false} onChange={() => {}} />)
  expect(screen.getByLabelText('Qtd')).not.toHaveAttribute('aria-invalid')
})
