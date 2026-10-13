import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { FilamentsScreen } from './FilamentsScreen'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ')

test('cadastra um filamento e mostra o preço por kg', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  await userEvent.type(screen.getByLabelText('Cor'), 'Azul')
  await userEvent.clear(screen.getByLabelText('Preço pago'))
  await userEvent.type(screen.getByLabelText('Preço pago'), '120,00')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  const item = await screen.findByText(/PLA Azul \(Voolt\)/)
  expect(norm(item.textContent)).toContain('R$ 120,00/kg')
})

test('arquivar tira da lista', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Arquivar' }))
  await waitFor(() => expect(screen.queryByText(/Voolt/)).toBeNull())
})

test('Salvar fica desabilitado sem marca', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled()
})

test('Salvar fica desabilitado com peso do rolo zero', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  await userEvent.clear(screen.getByLabelText('Peso do rolo (g)'))
  await userEvent.type(screen.getByLabelText('Peso do rolo (g)'), '0')
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
})
