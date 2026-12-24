import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from '../quote/form'
import { PartForm } from './PartForm'
import { newPart } from './record'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('arquivo G-code sintético preenche horas e gramas e salva', async () => {
  const onSave = vi.fn()
  render(<PartForm part={newPart(ctx)} ctx={ctx} onSave={onSave} onCancel={() => {}} />)
  const file = new File(['; total estimated time: 2h 0m 0s\n; filament used [g] = 50\n; printer_model = Elegoo Neptune 4 Pro\n'], 'peca.gcode')
  await userEvent.upload(screen.getByLabelText('Arquivo fatiado'), file)
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('50')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ printHours: 2, printerId: 'seed-printer-n4pro' }))
})

test('salvar fica desabilitado sem nome e não salva com quantidade menor que 1', async () => {
  const onSave = vi.fn()
  render(<PartForm part={newPart(ctx)} ctx={ctx} onSave={onSave} onCancel={() => {}} />)
  const save = screen.getByRole('button', { name: 'Salvar' })
  await userEvent.clear(screen.getByLabelText('Nome da peça'))
  expect(save).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Nome da peça'), 'A')
  expect(save).toBeEnabled()
  await userEvent.clear(screen.getByLabelText('Quantidade'))
  await userEvent.type(screen.getByLabelText('Quantidade'), '0')
  expect(screen.getByLabelText('Quantidade')).toHaveAccessibleDescription('Use um valor a partir de 1.')
  fireEvent.submit(save.closest('form')!)
  expect(onSave).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Quantidade')).toHaveFocus()
})

test('tempo inválido mostra erro e desabilita Salvar', async () => {
  const onSave = vi.fn()
  render(<PartForm part={newPart(ctx)} ctx={ctx} onSave={onSave} onCancel={() => {}} />)
  const hours = screen.getByLabelText(/Tempo de impressão/)
  await userEvent.type(hours, 'abc')
  expect(screen.getByText('Não entendi. Use 4h20, 37min ou 1:22.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  await userEvent.clear(hours)
  await userEvent.type(hours, '2h30')
  expect(screen.queryByText('Não entendi. Use 4h20, 37min ou 1:22.')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled()
})

test('a dica de validação só aparece, visível e descrevendo o botão, quando o formulário é inválido', async () => {
  render(<PartForm part={newPart(ctx)} ctx={ctx} onSave={() => {}} onCancel={() => {}} />)
  const save = screen.getByRole('button', { name: 'Salvar' })
  expect(save).not.toHaveAttribute('title')
  expect(save).toHaveAccessibleDescription('')
  await userEvent.clear(screen.getByLabelText('Nome da peça'))
  expect(save).toBeDisabled()
  expect(screen.getByText('Informe o nome e uma quantidade maior que zero.')).toBeVisible()
  expect(save).toHaveAccessibleDescription('Informe o nome e uma quantidade maior que zero.')
})
