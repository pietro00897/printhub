import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { emptyItem, type QuoteContext } from './form'
import { ItemEditor } from './ItemEditor'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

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

// Proteção contra a regressão da rolagem lateral a 360 px (VZ6): o jsdom não mede
// layout, então conferimos as classes que mantêm o cabeçalho e a lista contidos.
// FT5: título e remover na 1ª linha; os links na 2ª, em todas as larguras.
test('cabeçalho do item: título e remover na 1ª linha, links na 2ª, sem estourar a largura', () => {
  const item = { ...emptyItem(ctx), name: 'Nome muito longo '.repeat(8) }
  render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={() => {}} onFiles={() => {}} onPickRecent={() => {}} />,
  )
  const h3 = screen.getByRole('heading', { level: 3 })
  const header = h3.parentElement!
  const label = screen.getByText('Preencher com arquivo fatiado').closest('label')!
  const links = label.parentElement!
  const pick = screen.getByRole('button', { name: /^Escolher dos fatiados recentes para / })
  const remove = screen.getByRole('button', { name: /^Remover / })
  expect(h3).toHaveClass('min-w-0', 'truncate')
  expect(header).toHaveClass('grid', 'grid-cols-[minmax(0,1fr)_auto]')
  expect(header).not.toHaveClass('flex')
  expect(links).toHaveClass('col-span-2', 'row-start-2', 'flex', 'flex-wrap')
  expect(links).toContainElement(pick)
  expect(pick).toHaveTextContent('Escolher dos recentes')
  expect(label).toHaveClass('min-h-11')
  expect(pick).toHaveClass('min-h-11')
  expect(remove).toHaveClass('size-11', 'md:size-9', 'row-start-1', 'col-start-2')
  expect(header.closest('section')).toHaveClass('min-w-0')
  // ordem do DOM = ordem visual: nome, remover, links
  expect(h3.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(remove.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(label.compareDocumentPosition(pick) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('cabeçalho do item: sem links ou sem remover continua íntegro', () => {
  const item = { ...emptyItem(ctx), name: 'Vaso' }
  const { unmount } = render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={() => {}} />,
  )
  expect(screen.getByRole('button', { name: 'Remover Vaso' })).toHaveClass('col-start-2')
  expect(screen.queryByText('Preencher com arquivo fatiado')).toBeNull()
  expect(screen.queryByText('Escolher dos recentes')).toBeNull()
  unmount()
  render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null} onFiles={() => {}} />,
  )
  expect(screen.getByText('Preencher com arquivo fatiado').closest('label')!.parentElement).toHaveClass('row-start-2', 'col-span-2')
  expect(screen.queryByRole('button', { name: /^Remover / })).toBeNull()
})

test('Escolher dos recentes chama onPickRecent e desabilita com o orçamento congelado', async () => {
  const onPickRecent = vi.fn()
  const item = { ...emptyItem(ctx), name: 'Vaso' }
  const { rerender } = render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null} onPickRecent={onPickRecent} />,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Escolher dos fatiados recentes para Vaso' }))
  expect(onPickRecent).toHaveBeenCalledOnce()
  rerender(<ItemEditor item={item} index={0} ctx={ctx} single={false} frozen breakdown={null} missing={[]} onChange={() => {}} onRemove={null} onPickRecent={onPickRecent} />)
  expect(screen.getByRole('button', { name: 'Escolher dos fatiados recentes para Vaso' })).toBeDisabled()
})

// Antes era "Mão de obra (h/un)" em horas; agora o campo é "Acabamento (min)" e guarda nas mesmas horas.
test('Acabamento em minutos: mostra "min", o leitor de tela ouve "em minutos por unidade" e grava em horas', async () => {
  function Host() {
    const [item, setItem] = useState(() => ({ ...emptyItem(ctx), name: 'Vaso', laborHours: 0.5 }))
    return (
      <>
        <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onRemove={null}
          onChange={(patch) => setItem((cur) => ({ ...cur, ...patch }))} />
        <output data-testid="horas">{item.laborHours}</output>
      </>
    )
  }
  render(<Host />)
  expect(screen.getByText('Acabamento (min)')).toBeInTheDocument()
  const input = screen.getByRole('textbox', { name: 'Acabamento, em minutos por unidade' })
  expect(input).toHaveValue('30')
  await userEvent.clear(input)
  await userEvent.type(input, '15')
  expect(screen.getByTestId('horas')).toHaveTextContent('0.25')
})

test('Acabamento também aparece com um item só', () => {
  render(<ItemEditor item={{ ...emptyItem(ctx), laborHours: 1 / 3 }} index={0} ctx={ctx} single frozen={false} breakdown={null} missing={[]} onChange={() => {}} onRemove={null} />)
  expect(screen.getByRole('textbox', { name: 'Acabamento, em minutos por unidade' })).toHaveValue('20')
})

test('com desconto, Unitário e Subtotal do bloco são os de antes do desconto', () => {
  const item = { ...emptyItem(ctx), name: 'Vaso', quantity: 2 }
  render(
    <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} missing={[]} onChange={() => {}} onRemove={null}
      breakdown={{ itemId: item.id, costCents: 1000, suggestedUnitCents: 2000, unitPriceCents: 1800, subtotalCents: 3600, listUnitPriceCents: 2000, listSubtotalCents: 4000 }} />,
  )
  expect(screen.getByLabelText('Unitário')).toHaveValue('20,00')
  expect(screen.getByTestId(`subtotal-${item.id}`)).toHaveTextContent('R$ 40,00')
})

test('Quantidade mostra o valor usado (mínimo 1) ao sair do campo e Acabamento não aceita negativo', async () => {
  function Host() {
    const [item, setItem] = useState(() => ({ ...emptyItem(ctx), name: 'Vaso', quantity: 1 }))
    return (
      <>
        <ItemEditor item={item} index={0} ctx={ctx} single={false} frozen={false} breakdown={null} missing={[]} onRemove={null}
          onChange={(patch) => setItem((cur) => ({ ...cur, ...patch }))} />
        <output data-testid="qtd">{item.quantity}</output>
        <output data-testid="mao">{item.laborHours}</output>
      </>
    )
  }
  render(<Host />)
  const qtd = screen.getByLabelText('Quantidade')
  await userEvent.clear(qtd)
  await userEvent.type(qtd, '0')
  await userEvent.tab()
  expect(qtd).toHaveValue('1')
  expect(screen.getByTestId('qtd')).toHaveTextContent('1')
  const mao = screen.getByLabelText('Acabamento, em minutos por unidade')
  await userEvent.clear(mao)
  await userEvent.type(mao, '-3')
  expect(mao).toHaveAttribute('aria-invalid', 'true')
  await userEvent.tab()
  expect(mao).toHaveValue('0')
  expect(screen.getByTestId('mao')).toHaveTextContent('0')
})
