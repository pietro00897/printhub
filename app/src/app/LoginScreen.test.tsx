import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { LoginScreen } from './LoginScreen'

test('envia e-mail e senha', async () => {
  const signIn = vi.fn().mockResolvedValue(undefined)
  render(<LoginScreen signIn={signIn} />)
  await userEvent.type(screen.getByLabelText('E-mail'), 'pedro@exemplo.com')
  await userEvent.type(screen.getByLabelText('Senha'), 'segredo')
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  expect(signIn).toHaveBeenCalledWith('pedro@exemplo.com', 'segredo')
})

test('mostra erro quando o login falha', async () => {
  render(<LoginScreen signIn={vi.fn().mockRejectedValue(Object.assign(new Error('Invalid login credentials'), { code: 'invalid_credentials' }))} />)
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha incorretos')
})

test('explica e-mail não confirmado', async () => {
  render(<LoginScreen signIn={vi.fn().mockRejectedValue(Object.assign(new Error('Email not confirmed'), { code: 'email_not_confirmed' }))} />)
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ainda não confirmado')
})

test('explica falha de rede', async () => {
  render(<LoginScreen signIn={vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))} />)
  await userEvent.click(screen.getByRole('button', { name: 'Entrar' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor')
})
