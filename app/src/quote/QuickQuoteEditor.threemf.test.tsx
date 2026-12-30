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

test('#89: projeto do Orca/Flash Studio salvo sem fatiar abre a importação em vez de não preencher nada', async () => {
  const info = '<config><header/><plate><metadata key="index" value="1"/><metadata key="prediction" value="0"/><filament id="1" type="PLA" color="#FFFFFF" used_g="0"/></plate></config>'
  const zip = zipSync({ 'Metadata/slice_info.config': strToU8(info), '3D/3dmodel.model': strToU8('<model/>') })
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), new File([zip as BlobPart], 'projeto.3mf'))
  await screen.findByRole('dialog', { name: 'Importar arquivos' })
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar ao orçamento' }))
  expect(screen.getByText('estimado')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('496')
})

test('#89: 3MF fatiado no campo do topo preenche tempo e gramas', async () => {
  const info = '<config><plate><metadata key="prediction" value="5400"/><filament id="1" type="PLA" color="#FFFFFF" used_g="21.5"/></plate></config>'
  const zip = zipSync({ 'Metadata/slice_info.config': strToU8(info) })
  render(<QuickQuoteEditor ctx={ctx} />)
  await userEvent.upload(screen.getByLabelText('Escolher arquivos'), new File([zip as BlobPart], 'fatiado.gcode.3mf'))
  expect(await screen.findByDisplayValue('1h30')).toBeInTheDocument()
  expect(screen.getByLabelText('Gramas 1')).toHaveValue('21,5')
  expect(screen.queryByRole('dialog')).toBeNull()
})
