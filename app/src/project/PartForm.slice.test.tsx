import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_PRINTERS, SEED_SETTINGS } from '../db/seeds'
import type { Agent } from '../domain/types'
import type { QuoteContext } from '../quote/form'

const agent: Agent = {
  id: 'a1', name: 'PC', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca', 'slice:orca-flashforge'],
  presets: {}, paused: false, lastSeen: new Date().toISOString(), createdAt: '',
}
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: [agent], loading: false, error: null, online: true, refresh: async () => {} }) }))
vi.mock('../agents/jobsClient', () => ({
  createSliceJob: vi.fn(), cancelJob: vi.fn(), downloadUrl: vi.fn(), getJob: vi.fn(async () => null), watchJob: vi.fn(() => () => {}),
}))

import { PartForm } from './PartForm'
import { newPart } from './record'

const ctx: QuoteContext = { printers: SEED_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('STL na peça abre o painel de fatiamento sem alterar a peça', async () => {
  render(<PartForm part={newPart(ctx)} ctx={ctx} onSave={() => {}} onCancel={() => {}} onAttachOutput={async () => {}} />)
  await userEvent.upload(screen.getByLabelText('Arquivo fatiado'), new File(['solid'], 'peca.stl'))
  expect(await screen.findByRole('button', { name: 'Fatiar' })).toBeEnabled()
  expect(screen.getByLabelText('Tempo de impressão')).toHaveValue('')
})
