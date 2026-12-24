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
  expect(await screen.findByRole('status')).toHaveTextContent('A nova senha precisa ser diferente da atual.')
})

test.each([
  [{ code: 'same_password' }, 'A nova senha precisa ser diferente da atual.'],
  [{ code: 'weak_password' }, 'Senha fraca'],
  [{ code: 'reauthentication_needed' }, 'Por segurança, saia e entre de novo'],
  [{ name: 'AuthSessionMissingError' }, 'Sua sessão expirou. Entre de novo.'],
  [{ name: 'AuthRetryableFetchError' }, 'Sem conexão com o servidor'],
  [{}, 'Não foi possível trocar a senha. Tente de novo em instantes.'],
])('erro do Auth %o vira português', async (extra, text) => {
  const err = Object.assign(new Error('Something went wrong'), extra)
  render(<PasswordSection changePassword={vi.fn().mockRejectedValue(err)} />)
  await userEvent.type(screen.getByLabelText('Nova senha'), 'novaSenha123')
  await userEvent.type(screen.getByLabelText('Repita a nova senha'), 'novaSenha123')
  await userEvent.click(screen.getByRole('button', { name: 'Trocar senha' }))
  expect(await screen.findByRole('status')).toHaveTextContent(text)
  expect(screen.getByRole('status')).not.toHaveTextContent('Something went wrong')
})
