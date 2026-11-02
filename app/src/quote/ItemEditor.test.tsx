import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import { emptyItem, type QuoteContext } from './form'
import { ItemEditor } from './ItemEditor'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('com vários itens mostra Unitário, Subtotal e remove pelo botão', async () => {
  const onRemove = vi.fn()
  const item = { ...emptyItem(ctx), name: 'Vaso' }
  render(
    <ItemEditor
      item={item} index={0} ctx={ctx} single={false} frozen={false} missing={[]} onChange={() => {}} onRemove={onRemove}
      breakdown={{ itemId: item.id, costCents: 1000, suggestedUnitCents: 2000, unitPriceCents: 2000, subtotalCents: 2000 }}
    />,
  )
  expect(screen.getByRole('heading', { level: 3, name: 'Vaso' })).toBeInTheDocument()
  expect(screen.getByLabelText('Unitário')).toHaveValue('20,00')
  expect(screen.getByText('Subtotal')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remover Vaso' }))
  expect(onRemove).toHaveBeenCalledOnce()
})

test('item estimado mostra o selo, a ajuda do tempo e o Fatiar no agente', async () => {
  const onStart = vi.fn()
  const item = { ...emptyItem(ctx), name: 'Vaso', hoursText: '4h32', estimated: true }
  render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null}
      slice={{ blocker: null, onStart, onCancel: () => {} }} />,
  )
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.getByText('Peso e tempo calculados pelo volume da malha.')).toBeInTheDocument()
  expect(screen.getByText('= 4h32 (estimado)')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar no agente' }))
  expect(onStart).toHaveBeenCalledOnce()
})

test('item de vários arquivos: texto, peças, botão da mesa com nome acessível', async () => {
  const onStart = vi.fn()
  const item = { ...emptyItem(ctx), name: 'Kit', hoursText: '2h', estimated: true }
  render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null}
      slice={{ blocker: null, onStart, onCancel: () => {} }} table={{ files: 2, parts: [{ name: 'a.stl', copies: 1 }, { name: 'b.stl', copies: 4 }], printerName: 'X' }} />,
  )
  expect(screen.getByText('2 arquivos, 5 peças numa mesa')).toBeInTheDocument()
  expect(screen.getByText('Ver peças (5)')).toBeInTheDocument()
  expect(screen.getByText('b.stl ×4')).toBeInTheDocument()
  expect(screen.queryByText(/fatie o conjunto no fatiador/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Fatiar a mesa de Kit (5 peças)' }))
  expect(onStart).toHaveBeenCalledOnce()
})

test('item sem estimated não mostra o selo', () => {
  render(<ItemEditor item={{ ...emptyItem(ctx), name: 'Vaso' }} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null} />)
  expect(screen.queryByText('estimado')).toBeNull()
})
