import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import App from './App'

test('renderiza o título', () => {
  render(<App />)
  expect(screen.getByRole('heading', { name: 'PrintHub' })).toBeInTheDocument()
})
