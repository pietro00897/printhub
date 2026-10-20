import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { PasswordSection } from './PasswordSection'

test('troca a senha quando as duas conferem', async () => {
  const changePassword = vi.fn().mockResolvedValue(undefined)
  render(<PasswordSection changePassword={changePassword} />)
  const btn = screen.getByRole('button', { name: 'Trocar senha' })
  expect(btn).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Nova senha'), 'novaSenha123')
  await userEvent.type(screen.getByLabelText('Repita a nova senha'), 'novaSenha123')
  await userEvent.click(btn)
  expect(changePassword).toHaveBeenCalledWith('novaSenha123')
  expect(await screen.findByRole('status')).toHaveTextContent('Senha alterada.')
})

test('bloqueia senha curta ou diferente', async () => {
  const changePassword = vi.fn()
  render(<PasswordSection changePassword={changePassword} />)
  await userEvent.type(screen.getByLabelText('Nova senha'), 'abc')
  expect(screen.getByText('Use pelo menos 8 caracteres.')).toBeInTheDocument()
  await userEvent.type(screen.getByLabelText('Repita a nova senha'), 'abd')
  expect(screen.getByText('As senhas não conferem.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Trocar senha' })).toBeDisabled()
})

test('mostra o erro do servidor', async () => {
  render(<PasswordSection changePassword={vi.fn().mockRejectedValue(new Error('New password should be different from the old password.'))} />)
  await userEvent.type(screen.getByLabelText('Nova senha'), 'novaSenha123')
  await userEvent.type(screen.getByLabelText('Repita a nova senha'), 'novaSenha123')
  await userEvent.click(screen.getByRole('button', { name: 'Trocar senha' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Não foi possível trocar a senha')
})
