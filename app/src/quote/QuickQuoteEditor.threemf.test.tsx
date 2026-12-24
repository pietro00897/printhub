import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { strToU8, zipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'

vi.mock('../viewer/loadModel', async () => {
  const three = await import('three')
  return {
    loadModel: () => ({ object: new three.Mesh(new three.BoxGeometry(100, 100, 100)), triangles: 12, size: [100, 100, 100] }),
  }
})
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('um .3mf não fatiado entra como estimado, com selo', async () => {
  const zip = zipSync({ '3D/3dmodel.model': strToU8('<model/>') })
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), new File([zip as BlobPart], 'modelo.3mf'))
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('496')
})
