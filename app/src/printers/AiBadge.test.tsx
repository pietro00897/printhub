import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { AiBadge } from './AiBadge'

test.each([
  [undefined, null, 'IA: desligada'],
  ['off', null, 'IA: desligada'],
  ['warming', null, 'IA: aquecendo'],
  ['watching', 0.12, 'IA: observando · 0,12'],
  ['alert', 0.8, 'IA: alerta! · 0,80'],
  ['error', null, 'IA: com erro'],
] as const)('%s / %s -> %s', (state, score, label) => {
  render(<AiBadge state={state} score={score} />)
  expect(screen.getByText(label)).toBeInTheDocument()
})

test('cor por faixa de score', () => {
  const { rerender } = render(<AiBadge state="watching" score={0.1} />)
  expect(screen.getByText(/observando/).className).toContain('emerald')
  rerender(<AiBadge state="watching" score={0.4} />)
  expect(screen.getByText(/observando/).className).toContain('amber')
  rerender(<AiBadge state="watching" score={0.9} />)
  expect(screen.getByText(/observando/).className).toContain('red')
})
