import { expect, test, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'
import { readImportFile } from './importFiles'
import { tetraFile } from './testFixtures'
import { TEST_PRINTERS } from '../test/fixtures'

// o módulo do visualizador (three) não baixa
vi.mock('../viewer/loadModel', () => {
  throw new Error('Failed to fetch dynamically imported module')
})

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

test('falha ao baixar o three vira linha de erro com o texto de conexão', async () => {
  const row = await readImportFile(tetraFile(), ctx)
  expect(row).toMatchObject({ kind: 'error', message: 'Não foi possível calcular o volume. Verifique a conexão e tente de novo.' })
})
