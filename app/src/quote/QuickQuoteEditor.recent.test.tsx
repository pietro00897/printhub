import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'

const sliced = vi.hoisted(() => ({ list: vi.fn(), thumbs: vi.fn(), download: vi.fn() }))
vi.mock('../sliced/slicedClient', async (orig) => ({
  ...(await orig<typeof import('../sliced/slicedClient')>()),
  listSlicedFiles: sliced.list,
  thumbUrls: sliced.thumbs,
  downloadSlicedFile: sliced.download,
}))
import type { QuoteContext } from './form'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { gcodeFile } from './testFixtures'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }
const recent = (id: string, name: string) => ({
  id, agentId: null, source: 'folder', fileName: `${name}.gcode`, projectName: name, storagePath: `u/${id}`, thumbPath: null,
  materials: [], hours: null, printerModel: null, warnings: [], sizeBytes: 1, createdAt: '2026-01-01T10:00:00Z',
})

beforeEach(() => {
  sliced.list.mockReset().mockResolvedValue([recent('r1', 'Suporte'), recent('r2', 'Vaso')])
  sliced.thumbs.mockReset().mockResolvedValue(new Map())
  sliced.download.mockReset().mockImplementation(async (f: { projectName: string }) => gcodeFile(`${f.projectName}.gcode`))
})

test('1 item: "Escolher dos fatiados recentes" fica fora da zona tracejada e preenche o item com 1 arquivo', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  const pick = screen.getByRole('button', { name: 'Escolher dos fatiados recentes' })
  expect(pick.closest('label')).toBeNull()
  expect(pick).toHaveClass('min-h-11')
  await userEvent.click(pick)
  const dialog = screen.getByRole('dialog', { name: 'Escolher dos recentes' })
  await within(dialog).findByRole('list', { name: 'Fatiados' })
  await userEvent.click(within(dialog).getByText('Suporte'))
  await userEvent.click(within(dialog).getByRole('button', { name: 'Usar este arquivo' }))
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('1 item: vários recentes abrem a janela de importação, um item por arquivo', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Escolher dos fatiados recentes' }))
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Suporte'))
  await userEvent.click(screen.getByText('Vaso'))
  await userEvent.click(screen.getByRole('button', { name: 'Usar 2 arquivos' }))
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  await screen.findByText(/2 arquivos lidos/)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByRole('heading', { level: 3, name: 'Suporte' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 3, name: 'Vaso' })).toBeInTheDocument()
})

test('vários itens: botão da fileira de baixo e do cabeçalho do item', async () => {
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar item' }))
  const row = screen.getByRole('button', { name: 'Escolher dos recentes' })
  expect(row).toHaveTextContent('Escolher dos recentes')
  const headerLinks = screen.getAllByRole('button', { name: /^Escolher dos fatiados recentes para / })
  expect(headerLinks).toHaveLength(2)
  // pelo item: 1 arquivo preenche aquele item
  await userEvent.click(headerLinks[1])
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Vaso'))
  await userEvent.click(screen.getByRole('button', { name: 'Usar este arquivo' }))
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
  // pela fileira: 1 arquivo abre a janela de importação (não há item de destino)
  await userEvent.click(screen.getByRole('button', { name: 'Escolher dos recentes' }))
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Suporte'))
  await userEvent.click(screen.getByRole('button', { name: 'Usar este arquivo' }))
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
})

test('startFiles: 1 arquivo preenche o item; vários abrem a importação', async () => {
  const { unmount } = render(<QuickQuoteEditor ctx={ctx} startFiles={[gcodeFile('um.gcode')]} />)
  expect(await screen.findByDisplayValue('2h00')).toBeInTheDocument()
  expect(screen.queryByRole('dialog')).toBeNull()
  unmount()
  render(<QuickQuoteEditor ctx={ctx} startFiles={[gcodeFile('um.gcode'), gcodeFile('dois.gcode')]} />)
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await screen.findByText(/2 arquivos lidos/)
  expect(screen.getByRole('radio', { name: 'Itens separados' })).toBeChecked()
})
