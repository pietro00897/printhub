import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { gcodeFile } from './testFixtures'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const printerField = () => screen.getByText('Impressora', { selector: 'span' }).closest('label') as HTMLElement

test('#90: a borda do que o arquivo não trouxe some sozinha e o aviso em texto fica', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  // O G-code de teste não diz a impressora.
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), gcodeFile())
  await screen.findByDisplayValue('2h00')
  expect(printerField().className).toContain('outline-amber-400')
  expect(printerField().className).toContain('motion-reduce:transition-none')
  await waitFor(() => expect(printerField().className).toContain('outline-transparent'), { timeout: 5000 })
  expect(screen.getByText('O arquivo não diz a impressora: confira qual usar.')).toBeInTheDocument()
}, 10000)

test('#90: escolher a impressora tira a borda na hora', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), gcodeFile())
  await screen.findByDisplayValue('2h00')
  const select = printerField().querySelector('select') as HTMLSelectElement
  const other = Array.from(select.options).find((o) => o.value !== select.value)!
  await userEvent.selectOptions(select, other.value)
  expect(printerField().className).toContain('outline-transparent')
})
