import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, expect, test } from 'vitest'
import { DraftNotice } from './DraftNotice'
import { flushDraft, getDraft, removeDraft, resetDraftsForTest } from './drafts'
import { useDraft } from './useDraft'

beforeEach(() => resetDraftsForTest())

function Form({ id = 'f', saved = '' }: { id?: string; saved?: string }) {
  const d = useDraft(`test:${id}`, () => ({ name: saved }))
  return (
    <div>
      <DraftNotice recovered={d.recovered} onDiscard={d.discard} />
      <input aria-label="Nome" value={d.value.name} onChange={(e) => d.setValue({ name: e.target.value })} />
      <button onClick={d.clear}>Salvar</button>
    </div>
  )
}

// A troca de aba desmonta a tela e monta de novo.
function Tabs() {
  const [tab, setTab] = useState<'a' | 'b'>('a')
  return (
    <div>
      <button onClick={() => setTab('a')}>Aba A</button>
      <button onClick={() => setTab('b')}>Aba B</button>
      {tab === 'a' ? <Form /> : <p>Outra aba</p>}
    </div>
  )
}

test('trocar de aba e voltar mantém o que foi digitado', async () => {
  render(<Tabs />)
  await userEvent.type(screen.getByLabelText('Nome'), 'Suporte de fone')
  await userEvent.click(screen.getByText('Aba B'))
  expect(screen.queryByLabelText('Nome')).toBeNull()
  await userEvent.click(screen.getByText('Aba A'))
  expect(screen.getByLabelText('Nome')).toHaveValue('Suporte de fone')
  expect(screen.queryByText('Rascunho recuperado')).toBeNull() // na mesma sessão volta em silêncio
})

test('salvar limpa o rascunho', async () => {
  render(<Tabs />)
  await userEvent.type(screen.getByLabelText('Nome'), 'abc')
  await userEvent.click(screen.getByText('Salvar'))
  expect(getDraft('test:f')).toBeNull()
  await userEvent.click(screen.getByText('Aba B'))
  await userEvent.click(screen.getByText('Aba A'))
  expect(getDraft('test:f')).toBeNull() // desmontar não regrava o que já foi salvo
})

test('ao reabrir o app volta com o aviso e Descartar limpa', async () => {
  const first = render(<Form />)
  await userEvent.type(screen.getByLabelText('Nome'), 'abc')
  flushDraft('test:f')
  first.unmount()
  resetDraftsForTest({ keepStorage: true }) // app fechado e aberto de novo
  render(<Form />)
  expect(screen.getByLabelText('Nome')).toHaveValue('abc')
  expect(screen.getByText('Rascunho recuperado')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Descartar' }))
  expect(screen.getByLabelText('Nome')).toHaveValue('')
  expect(screen.queryByText('Rascunho recuperado')).toBeNull()
  expect(getDraft('test:f')).toBeNull()
})

test('voltar ao valor original não deixa rascunho', async () => {
  render(<Form saved="x" />)
  await userEvent.type(screen.getByLabelText('Nome'), 'y')
  expect(getDraft('test:f')).not.toBeNull()
  await userEvent.type(screen.getByLabelText('Nome'), '{Backspace}')
  expect(getDraft('test:f')).toBeNull()
})

test('apagar a chave por fora (salvar em outro componente) vence a gravação ao desmontar', async () => {
  const { result, unmount } = renderHook(() => useDraft('test:o', () => 1))
  act(() => result.current.setValue(2))
  removeDraft('test:o')
  unmount()
  expect(getDraft('test:o')).toBeNull()
})

test('setValue aceita função e usa o valor mais recente', () => {
  const { result } = renderHook(() => useDraft('test:fn', () => 0))
  act(() => {
    result.current.setValue((n) => n + 1)
    result.current.setValue((n) => n + 1)
  })
  expect(result.current.value).toBe(2)
})
