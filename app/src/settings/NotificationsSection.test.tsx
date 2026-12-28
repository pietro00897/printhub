import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import type { Agent } from '../domain/types'
import { NotificationsSection } from './NotificationsSection'
import { generateTopic, ntfyServerError } from './ntfyTopic'
import { seedTestData } from '../test/fixtures'

const m = vi.hoisted(() => ({
  agents: [] as Agent[],
  insertJob: vi.fn(async () => ({})),
  openExternal: vi.fn(async (_url: string) => {}),
}))
vi.mock('../agents/useAgents', () => ({
  useAgents: () => ({ agents: m.agents, loading: false, error: null, online: true, refresh: async () => {} }),
}))
vi.mock('../agents/jobsClient', () => ({ insertJob: m.insertJob }))
vi.mock('../platform/openExternal', () => ({ openExternal: m.openExternal }))

const agent = (caps: string[]): Agent => ({
  id: 'a1', name: 'PC', locationId: null, platform: 'linux', version: '1', capabilities: caps, presets: {},
  paused: false, lastSeen: new Date().toISOString(), createdAt: '',
})

beforeEach(async () => {
  vi.clearAllMocks()
  m.agents = []
  await db.delete()
  await db.open()
  await seedTestData(db)
})

const topicOf = async () => (await repo.settings.get(SETTINGS_ID))?.ntfyTopic

test('generateTopic: printhub- + 24 caracteres base32', () => {
  expect(generateTopic()).toMatch(/^printhub-[a-z2-7]{24}$/)
  expect(generateTopic()).not.toBe(generateTopic())
})

test('sem tópico, Gerar tópico salva e mostra o tópico', async () => {
  render(<NotificationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Gerar tópico' }))
  expect(await screen.findByTestId('ntfy-topic')).toHaveTextContent(/^printhub-[a-z2-7]{24}$/)
  expect(await topicOf()).toMatch(/^printhub-/)
})

test('Abrir no ntfy usa ntfy://host/topic e cai para https se falhar', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-abc' }))
  render(<NotificationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Abrir no ntfy' }))
  expect(m.openExternal).toHaveBeenCalledWith('ntfy://ntfy.sh/printhub-abc')
  m.openExternal.mockRejectedValueOnce(new Error('sem app'))
  await userEvent.click(screen.getByRole('button', { name: 'Abrir no ntfy' }))
  await waitFor(() => expect(m.openExternal).toHaveBeenLastCalledWith('https://ntfy.sh/printhub-abc'))
})

test('Enviar teste fica desabilitado sem agente online', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-abc' }))
  m.agents = [{ ...agent(['slice:orca']), paused: true }]
  render(<NotificationsSection />)
  expect(await screen.findByRole('button', { name: 'Enviar teste' })).toBeDisabled()
  expect(screen.getByText('Nenhum agente online com notificações')).toBeInTheDocument()
})

test('Enviar teste cria o job notify', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-abc' }))
  m.agents = [agent(['slice:orca'])]
  render(<NotificationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Enviar teste' }))
  expect(m.insertJob).toHaveBeenCalledWith({
    kind: 'notify',
    requires: 'notify',
    payload: { title: 'Teste do PrintHub', message: 'Se você está vendo isto, as notificações funcionam.' },
  })
})

test('Enviar teste sem internet mostra erro em português', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-abc' }))
  m.agents = [agent(['slice:orca'])]
  m.insertJob.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  render(<NotificationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Enviar teste' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Sem conexão com o servidor. Confira a internet e tente de novo.')
})

test('Enviar teste com erro desconhecido em inglês não mostra o inglês', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-abc' }))
  m.agents = [agent(['slice:orca'])]
  m.insertJob.mockRejectedValueOnce(new Error('Internal Server Error'))
  render(<NotificationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Enviar teste' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Não consegui enviar o teste. Tente de novo em instantes.')
})

test('Gerar novo pede confirmação e troca o tópico', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-old' }))
  render(<NotificationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Gerar novo' }))
  expect(await topicOf()).toBe('printhub-old')
  await userEvent.click(screen.getByRole('button', { name: 'Confirmar novo tópico' }))
  await waitFor(async () => expect(await topicOf()).toMatch(/^printhub-[a-z2-7]{24}$/))
})

test('servidor editável é salvo', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-abc' }))
  render(<NotificationsSection />)
  const input = await screen.findByLabelText('Servidor ntfy')
  await userEvent.clear(input)
  await userEvent.type(input, 'https://ntfy.example.com')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar servidor' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.ntfyServer).toBe('https://ntfy.example.com'))
})

test('ntfyServerError: só aceita endereço http(s) completo; vazio volta ao padrão', () => {
  expect(ntfyServerError('')).toBeUndefined()
  expect(ntfyServerError('https://ntfy.sh')).toBeUndefined()
  expect(ntfyServerError(' http://192.168.0.10:8080 ')).toBeUndefined()
  for (const bad of ['ntfy.sh', 'qualquer coisa', 'ftp://ntfy.sh', 'https://', 'javascript:alert(1)', 'https://ntfy .sh']) {
    expect(ntfyServerError(bad)).toBe('Use um endereço completo, como https://ntfy.sh.')
  }
})

test('servidor inválido mostra o erro e não deixa salvar', async () => {
  await repo.settings.update(SETTINGS_ID, (s) => ({ ...s, ntfyTopic: 'printhub-abc' }))
  render(<NotificationsSection />)
  const input = await screen.findByLabelText('Servidor ntfy')
  await userEvent.clear(input)
  await userEvent.type(input, 'meu servidor')
  expect(input).toHaveAttribute('aria-invalid', 'true')
  expect(input).toHaveAccessibleDescription('Use um endereço completo, como https://ntfy.sh.')
  expect(screen.getByRole('button', { name: 'Salvar servidor' })).toBeDisabled()
  expect((await repo.settings.get(SETTINGS_ID))?.ntfyServer).toBe('https://ntfy.sh')
})
