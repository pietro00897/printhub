import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { DeleteAccountSection } from './DeleteAccountSection'

test('só exclui depois de digitar a palavra de confirmação', async () => {
  const deleteAccount = vi.fn().mockResolvedValue(undefined)
  render(<DeleteAccountSection deleteAccount={deleteAccount} />)
  await userEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }))
  const go = screen.getByRole('button', { name: 'Excluir conta para sempre' })
  expect(go).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Digite EXCLUIR para confirmar'), 'excluir')
  expect(go).toBeDisabled()
  await userEvent.clear(screen.getByLabelText('Digite EXCLUIR para confirmar'))
  await userEvent.type(screen.getByLabelText('Digite EXCLUIR para confirmar'), 'EXCLUIR')
  await userEvent.click(go)
  expect(deleteAccount).toHaveBeenCalledOnce()
})

test('mostra o erro e deixa tentar de novo', async () => {
  const deleteAccount = vi.fn().mockRejectedValue(new Error('Sem internet'))
  render(<DeleteAccountSection deleteAccount={deleteAccount} />)
  await userEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }))
  await userEvent.type(screen.getByLabelText('Digite EXCLUIR para confirmar'), 'EXCLUIR')
  await userEvent.click(screen.getByRole('button', { name: 'Excluir conta para sempre' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem internet')
  expect(screen.getByRole('button', { name: 'Excluir conta para sempre' })).toBeEnabled()
})

test('cancelar fecha sem excluir', async () => {
  const deleteAccount = vi.fn()
  render(<DeleteAccountSection deleteAccount={deleteAccount} />)
  await userEvent.click(screen.getByRole('button', { name: 'Excluir minha conta' }))
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.getByRole('button', { name: 'Excluir minha conta' })).toBeInTheDocument()
  expect(deleteAccount).not.toHaveBeenCalled()
})
