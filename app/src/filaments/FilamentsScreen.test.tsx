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

async function createVoolt() {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Arquivar' }))
}

test('arquivar pede confirmação e move para Arquivados', async () => {
  await createVoolt()
  expect(screen.getByText(/Voolt/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  expect(await screen.findByText('Arquivados (1)')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull()
})

test('cancelar a confirmação mantém o filamento', async () => {
  await createVoolt()
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(screen.getByRole('button', { name: 'Arquivar' })).toBeInTheDocument()
  expect((await db.filaments.toArray()).every((f) => !f.archived)).toBe(true)
})

test('restaurar devolve o filamento à lista', async () => {
  await createVoolt()
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Restaurar' }))
  await waitFor(() => expect(screen.queryByText(/Arquivados/)).toBeNull())
  expect(screen.getByRole('button', { name: 'Arquivar' })).toBeInTheDocument()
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

test('a dica do formulário só aparece quando inválido e não vira nome do botão', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  const save = screen.getByRole('button', { name: 'Salvar' })
  expect(save).toBeDisabled()
  expect(save).not.toHaveAttribute('title')
  expect(screen.getByText('Informe a marca e um peso de rolo maior que zero.')).toBeVisible()
  expect(save).toHaveAccessibleDescription('Informe a marca e um peso de rolo maior que zero.')
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  expect(save).toBeEnabled()
  expect(screen.queryByText(/Informe a marca/)).toBeNull()
  expect(save).toHaveAccessibleDescription('')
})
