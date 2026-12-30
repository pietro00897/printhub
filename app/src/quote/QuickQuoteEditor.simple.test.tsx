import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { AgentModeProvider } from '../app/agentMode'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { TEST_PRINTERS } from '../test/fixtures'
import type { QuoteContext } from './form'
import { QuickQuoteEditor } from './QuickQuoteEditor'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('modo simples (sem agente): sem "Escolher dos fatiados recentes"', async () => {
  localStorage.clear()
  render(<AgentModeProvider userId="u1" load={async () => []}><QuickQuoteEditor ctx={ctx} /></AgentModeProvider>)
  expect(await screen.findByText('Preencher com arquivos')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Escolher dos fatiados recentes' })).not.toBeInTheDocument()
})

test('com agente: "Escolher dos fatiados recentes" continua', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  expect(await screen.findByRole('button', { name: 'Escolher dos fatiados recentes' })).toBeInTheDocument()
})

test('modo simples com 2 itens: sem "Escolher dos recentes"', async () => {
  localStorage.clear()
  const { default: userEvent } = await import('@testing-library/user-event')
  render(<AgentModeProvider userId="u1" load={async () => []}><QuickQuoteEditor ctx={ctx} /></AgentModeProvider>)
  await userEvent.click(await screen.findByRole('button', { name: /Adicionar item/ }))
  expect(await screen.findByRole('button', { name: 'Importar arquivos' }).catch(() => screen.getByLabelText('Importar arquivos'))).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Escolher dos recentes' })).not.toBeInTheDocument()
})
