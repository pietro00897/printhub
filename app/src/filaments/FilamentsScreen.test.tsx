import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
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
  await userEvent.clear(screen.getByLabelText('Preço pago'))
  await userEvent.type(screen.getByLabelText('Preço pago'), '99,90')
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
  await userEvent.clear(screen.getByLabelText('Preço pago'))
  await userEvent.type(screen.getByLabelText('Preço pago'), '99,90')
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled()
})

test('peso do rolo zero mostra o erro no campo e não salva', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  const peso = screen.getByLabelText('Peso do rolo (g)')
  await userEvent.clear(peso)
  await userEvent.type(peso, '0')
  expect(peso).toHaveAttribute('aria-invalid', 'true')
  expect(peso).toHaveAccessibleDescription('Use um valor a partir de 1.')
  fireEvent.submit(screen.getByRole('form', { name: 'Filamento' }))
  expect(peso).toHaveFocus()
  expect((await repo.filaments.list()).some((f) => f.brand === 'Voolt')).toBe(false)
})

test('a dica do formulário só aparece quando inválido e não vira nome do botão', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  const save = screen.getByRole('button', { name: 'Salvar' })
  expect(save).toBeDisabled()
  expect(save).not.toHaveAttribute('title')
  expect(screen.getByText('Informe a marca e o preço pago (maior que zero).')).toBeVisible()
  expect(save).toHaveAccessibleDescription('Informe a marca e o preço pago (maior que zero).')
  await userEvent.type(screen.getByLabelText('Marca'), 'Voolt')
  expect(save).toHaveAccessibleDescription('Informe o preço pago (maior que zero).')
  await userEvent.clear(screen.getByLabelText('Preço pago'))
  await userEvent.type(screen.getByLabelText('Preço pago'), '99,90')
  expect(save).toBeEnabled()
  expect(screen.queryByText(/Informe a marca/)).toBeNull()
  expect(save).toHaveAccessibleDescription('')
})

test('preço zero não salva: o custo do filamento ficaria zerado', async () => {
  await repo.filaments.save({ id: 'f0', brand: 'Voolt', type: 'PLA', colorName: 'Azul', colorHex: '#1976d2', pricePaidCents: 9990, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false })
  render(<FilamentsScreen />)
  await userEvent.click(await screen.findByRole('button', { name: 'Editar' }))
  const price = screen.getByLabelText('Preço pago')
  await userEvent.clear(price)
  await userEvent.type(price, '0')
  const save = screen.getByRole('button', { name: 'Salvar' })
  expect(save).toBeDisabled()
  expect(save).toHaveAccessibleDescription('Informe o preço pago (maior que zero).')
  fireEvent.submit(screen.getByRole('form', { name: 'Filamento' }))
  expect((await repo.filaments.get('f0'))?.pricePaidCents).toBe(9990)
})

test('o nome da cor sugere a amostra; amostra escolhida à mão não muda', async () => {
  render(<FilamentsScreen />)
  await userEvent.click(screen.getByRole('button', { name: 'Novo filamento' }))
  const amostra = screen.getByLabelText('Cor (amostra)') as HTMLInputElement
  expect(amostra.value).toBe('#000000')
  await userEvent.type(screen.getByLabelText('Cor'), 'Branco')
  expect(amostra.value).toBe('#f5f5f5')
  await userEvent.clear(screen.getByLabelText('Cor'))
  await userEvent.type(screen.getByLabelText('Cor'), 'Transparente')
  expect(amostra.value).toBe('#e8f1f5')
  fireEvent.input(amostra, { target: { value: '#123456' } })
  await userEvent.type(screen.getByLabelText('Cor'), ' fosco')
  expect(amostra.value).toBe('#123456')
})

test('Catálogo lista os filamentos em ordem alfabética', async () => {
  const base = { colorHex: '#000000', pricePaidCents: 9990, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false }
  await repo.filaments.save({ ...base, id: 'a', brand: 'Voolt', type: 'PLA', colorName: 'Vermelho' })
  await repo.filaments.save({ ...base, id: 'b', brand: 'Sunlu', type: 'ABS', colorName: 'Preto' })
  await repo.filaments.save({ ...base, id: 'c', brand: 'Voolt', type: 'PLA', colorName: 'Azul' })
  render(<FilamentsScreen />)
  await screen.findByText(/ABS Preto/)
  const names = screen.getAllByText(/\((Voolt|Sunlu)\)/).map((el) => norm(el.textContent))
  expect(names.map((n) => n.split(' ·')[0])).toEqual(['ABS Preto (Sunlu)', 'PLA Azul (Voolt)', 'PLA Vermelho (Voolt)'])
})
