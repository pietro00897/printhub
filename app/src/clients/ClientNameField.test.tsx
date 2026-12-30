import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { ClientNameField } from './ClientNameField'
import { addClients, ensureClient, suggestClients } from './clients'
import type { Client } from '../domain/types'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

function Harness({ initial = '' }: { initial?: string }) {
  const [v, setV] = useState(initial)
  return (
    <>
      <ClientNameField label="Cliente" value={v} onChange={setV} />
      <output data-testid="valor">{v}</output>
    </>
  )
}

const c = (name: string): Client => ({ id: name, name, stage: 'orcamento', position: 0, orders: [], notes: '', updatedAt: '', deleted: false })

test('sugestões ignoram acento e caixa, quem começa com o texto vem antes e o nome já escrito some', () => {
  const list = [c('Ana Júlia'), c('Mariana'), c('Ana'), c('Bruno')]
  expect(suggestClients(list, 'ana').map((x) => x.name)).toEqual(['Ana Júlia', 'Mariana'])
  expect(suggestClients(list, 'JULIA').map((x) => x.name)).toEqual(['Ana Júlia'])
  expect(suggestClients(list, '  ')).toEqual([])
})

test('digitar mostra os clientes cadastrados; setas e Enter escolhem', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste', 'Anabela', 'Bruno'], db)
  render(<Harness />)
  const input = screen.getByRole('combobox', { name: 'Cliente' })
  await user.type(input, 'an')
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
  expect(input).toHaveAttribute('aria-expanded', 'true')
  await user.keyboard('{ArrowDown}{ArrowDown}')
  expect(input).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: 'Anabela' }).id)
  await user.keyboard('{Enter}')
  expect(screen.getByTestId('valor')).toHaveTextContent('Anabela')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(input).toHaveAttribute('aria-expanded', 'false')
})

test('clique escolhe; Esc fecha sem mudar o texto', async () => {
  const user = userEvent.setup()
  await addClients(['Ana Teste', 'Bruno'], db)
  render(<Harness />)
  const input = screen.getByRole('combobox', { name: 'Cliente' })
  await user.type(input, 'bru')
  await user.click(await screen.findByRole('option', { name: 'Bruno' }))
  expect(screen.getByTestId('valor')).toHaveTextContent('Bruno')
  await user.clear(input)
  await user.type(input, 'an')
  await screen.findByRole('option', { name: 'Ana Teste' })
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('option')).toBeNull()
  expect(screen.getByTestId('valor')).toHaveTextContent('an')
})

test('cliente com WhatsApp salvo: avisa que o envio abre a conversa direto', async () => {
  await ensureClient('Ana Teste', '(32) 99999-1234')
  render(<Harness initial="ana teste" />)
  expect(await screen.findByText('WhatsApp de Ana Teste salvo: o envio abre a conversa direto.')).toBeInTheDocument()
  // o número em si não aparece no orçamento
  expect(screen.queryByText(/99999/)).toBeNull()
})
