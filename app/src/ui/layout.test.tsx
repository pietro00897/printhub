import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { WeightBar } from './layout'

test('barra de rolo baixo usa o token danger, que troca por tema', () => {
  render(<WeightBar pct={10} color="#123456" low label="Peso" />)
  const fill = screen.getByRole('progressbar').firstElementChild as HTMLElement
  expect(fill.style.background).toBe('var(--color-danger)')
})

test('barra de rolo normal usa a cor do filamento', () => {
  render(<WeightBar pct={60} color="#123456" label="Peso" />)
  const fill = screen.getByRole('progressbar').firstElementChild as HTMLElement
  expect(fill.style.background).toContain('rgb(18, 52, 86)')
})
