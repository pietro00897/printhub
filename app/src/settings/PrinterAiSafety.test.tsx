import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import type { Agent } from '../domain/types'
import { SettingsScreen } from './SettingsScreen'
import { seedTestData } from '../test/fixtures'

const agentsMock = vi.hoisted(() => ({ agents: [] as Agent[] }))
vi.mock('../agents/useAgents', () => ({
  useAgents: () => ({ agents: agentsMock.agents, loading: false, error: null, online: true, refresh: async () => {} }),
}))

beforeEach(async () => {
  agentsMock.agents = []
  await db.delete()
  await db.open()
  await seedTestData(db)
})


test('REV-D: configuração parcial aparece como só avisar e salvar não concede permissão', async () => {
 const p = (await repo.printers.get('seed-printer-ad5x'))!
 await repo.printers.save({...p,ai:{autoPauseMin:5} as typeof p.ai})
 render(<SettingsScreen />)
 const form = await screen.findByRole('form',{name:'Impressora Flashforge AD5X'})
 expect(within(form).getByLabelText('Pausar sozinho após (min)')).toHaveValue('0')
 await userEvent.click(within(form).getByRole('button',{name:'Salvar'}))
 await waitFor(async()=>expect((await repo.printers.get(p.id))?.ai).toEqual({enabled:true,sensitivity:'media',autoPauseMin:0}))
})
test('REV-D2: selecionar prazo positivo a partir do bloco parcial é autorização explícita completa', async () => {
 const p = (await repo.printers.get('seed-printer-ad5x'))!
 await repo.printers.save({...p,ai:{autoPauseMin:5} as typeof p.ai})
 render(<SettingsScreen />)
 const form = await screen.findByRole('form',{name:'Impressora Flashforge AD5X'})
 const min = within(form).getByLabelText('Pausar sozinho após (min)')
 await userEvent.clear(min); await userEvent.type(min,'5')
 await userEvent.click(within(form).getByRole('button',{name:'Salvar'}))
 await waitFor(async()=>expect((await repo.printers.get(p.id))?.ai).toEqual({enabled:true,sensitivity:'media',autoPauseMin:5}))
})
test('REV-B/REV-D: prazo maior que a validade bloqueia salvar sem alterar dados persistidos', async () => {
 render(<SettingsScreen />)
 const form = await screen.findByRole('form',{name:'Impressora Flashforge AD5X'})
 const min = within(form).getByLabelText('Pausar sozinho após (min)')
 await userEvent.clear(min); await userEvent.type(min,'40000')
 expect(within(form).getByRole('button',{name:'Salvar'})).toBeDisabled()
 expect(min).toHaveAttribute('aria-invalid','true')
 expect((await repo.printers.get('seed-printer-ad5x'))?.ai).toBeUndefined()
})

test.each(['', 'abc', '1e309'])('REV-D: texto inválido %j não salva silenciosamente a permissão anterior', async (text) => {
  const p = (await repo.printers.get('seed-printer-ad5x'))!
  await repo.printers.save({ ...p, ai: { enabled: true, sensitivity: 'media', autoPauseMin: 5 } })
  render(<SettingsScreen />)
  const form = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  const min = within(form).getByLabelText('Pausar sozinho após (min)')
  await userEvent.clear(min)
  if (text) await userEvent.type(min, text)
  expect(min).toHaveValue(text)
  expect(min).toHaveAttribute('aria-invalid', 'true')
  expect(within(form).getByRole('button', { name: 'Salvar' })).toBeDisabled()
  expect((await repo.printers.get(p.id))?.ai?.autoPauseMin).toBe(5)
})
