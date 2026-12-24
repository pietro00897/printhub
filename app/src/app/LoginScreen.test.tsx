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

test('cria conta e avisa para confirmar o e-mail', async () => {
  const signUp = vi.fn().mockResolvedValue('confirm-email')
  render(<LoginScreen signIn={vi.fn()} signUp={signUp} />)
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  await userEvent.type(screen.getByLabelText('E-mail'), 'nova@exemplo.com')
  await userEvent.type(screen.getByLabelText('Senha (mínimo 8 caracteres)'), 'segredo123')
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  expect(signUp).toHaveBeenCalledWith('nova@exemplo.com', 'segredo123')
  expect(await screen.findByRole('status')).toHaveTextContent('Confira seu e-mail')
})

test('cadastro recusa senha curta sem chamar o servidor', async () => {
  const signUp = vi.fn()
  render(<LoginScreen signIn={vi.fn()} signUp={signUp} />)
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  await userEvent.type(screen.getByLabelText('E-mail'), 'nova@exemplo.com')
  await userEvent.type(screen.getByLabelText('Senha (mínimo 8 caracteres)'), 'curta')
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('pelo menos 8 caracteres')
  expect(signUp).not.toHaveBeenCalled()
})

test('botão do Google chama o login do Google', async () => {
  const google = vi.fn().mockResolvedValue(undefined)
  render(<LoginScreen signIn={vi.fn()} signInWithGoogle={google} />)
  await userEvent.click(screen.getByRole('button', { name: 'Continuar com Google' }))
  expect(google).toHaveBeenCalled()
})

test('mostra o erro que voltou do navegador', () => {
  render(<LoginScreen signIn={vi.fn()} initialError="O login com Google ainda não está ligado neste servidor." />)
  expect(screen.getByRole('alert')).toHaveTextContent('Google ainda não está ligado')
})

test('esqueci a senha pede o e-mail e manda o link', async () => {
  const resetPassword = vi.fn().mockResolvedValue(undefined)
  render(<LoginScreen signIn={vi.fn()} resetPassword={resetPassword} />)
  await userEvent.click(screen.getByRole('button', { name: 'Esqueci a senha' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Digite seu e-mail')
  expect(resetPassword).not.toHaveBeenCalled()
  await userEvent.type(screen.getByLabelText('E-mail'), 'ana@exemplo.com')
  await userEvent.click(screen.getByRole('button', { name: 'Esqueci a senha' }))
  expect(resetPassword).toHaveBeenCalledWith('ana@exemplo.com')
  expect(await screen.findByRole('status')).toHaveTextContent('mandamos um link')
})

test('depois de criar conta dá para reenviar a confirmação', async () => {
  const resendConfirmation = vi.fn().mockResolvedValue(undefined)
  render(<LoginScreen signIn={vi.fn()} signUp={vi.fn().mockResolvedValue('confirm-email')} resendConfirmation={resendConfirmation} />)
  expect(screen.queryByRole('button', { name: 'Reenviar e-mail de confirmação' })).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  await userEvent.type(screen.getByLabelText('E-mail'), 'bia@exemplo.com')
  await userEvent.type(screen.getByLabelText('Senha (mínimo 8 caracteres)'), 'senhaforte1')
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Reenviar e-mail de confirmação' }))
  expect(resendConfirmation).toHaveBeenCalledWith('bia@exemplo.com')
})

test('erro antigo do Google some ao trocar para criar conta', async () => {
  render(<LoginScreen signIn={vi.fn()} signUp={vi.fn()} initialError="Falhou o Google" />)
  expect(screen.getByRole('alert')).toHaveTextContent('Falhou o Google')
  await userEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('Continuar com Apple aparece quando há login da Apple e chama a função', async () => {
  const signInWithApple = vi.fn().mockResolvedValue(undefined)
  render(<LoginScreen signIn={vi.fn()} signInWithGoogle={vi.fn()} signInWithApple={signInWithApple} />)
  await userEvent.click(screen.getByRole('button', { name: 'Continuar com Apple' }))
  expect(signInWithApple).toHaveBeenCalledOnce()
})

test('sem login da Apple o botão não aparece', () => {
  render(<LoginScreen signIn={vi.fn()} signInWithGoogle={vi.fn()} />)
  expect(screen.queryByRole('button', { name: 'Continuar com Apple' })).not.toBeInTheDocument()
})
