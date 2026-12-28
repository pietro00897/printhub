import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import type { Agent, PrinterProfile, PrinterStatus } from '../domain/types'

const m = vi.hoisted(() => ({ agents: [] as unknown[], agentsError: null as string | null, agentsOnline: true, agentsLoading: false, statuses: new Map<string, unknown>(), snapshotUrl: vi.fn(), open: [] as unknown[] }))
vi.mock('./useAiAlerts', () => ({ useAiAlerts: () => ({ alerts: m.open, open: m.open }) }))
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: m.agents, loading: m.agentsLoading, error: m.agentsError, online: m.agentsOnline, refresh: vi.fn() }) }))
// sem rede no teste: o banner de baixas abriria um websocket real do Supabase
vi.mock('./usePendingDeductions', () => ({ usePendingDeductions: () => [], notifyPendingChanged: vi.fn() }))
vi.mock('./usePrinterStatus', () => ({ usePrinterStatus: () => ({ statuses: m.statuses, loading: false, error: null }) }))
vi.mock('./printersClient', async (orig) => ({ ...(await orig<typeof import('./printersClient')>()), snapshotUrl: m.snapshotUrl }))

import { PrintersScreen } from './PrintersScreen'

const prof = (id: string, name: string): PrinterProfile =>
  ({ id, name, powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, createdAt: '', updatedAt: '', deletedAt: null } as unknown as PrinterProfile)

const status = (patch: Partial<PrinterStatus>): PrinterStatus => ({
  printerId: 'p1', agentId: 'a1', state: 'idle', progress: 0, fileName: null, elapsedS: null, remainingS: null,
  nozzle: 25, nozzleTarget: 0, bed: 24, bedTarget: 0, light: null, message: null, snapshotPath: null, aiState: 'off', aiScore: null,
  updatedAt: new Date().toISOString(), ...patch,
})

const agent = (printerIds: string[]): Agent =>
  ({ id: 'a1', name: 'PC', locationId: null, platform: 'x', version: '1', capabilities: [], presets: {}, paused: false, lastSeen: new Date().toISOString(), createdAt: '',
    printers: printerIds.map((printerId) => ({ printerId, driver: 'moonraker', capabilities: [], cameraStreamUrl: null })) }) as Agent

beforeEach(async () => {
  await db.delete()
  await db.open()
  m.agents = []
  m.agentsError = null
  m.agentsOnline = true
  m.agentsLoading = false
  m.statuses = new Map()
  m.open = []
  m.snapshotUrl.mockReset().mockResolvedValue('https://s/x.jpg?token=1')
  await db.printers.clear()
})

async function seed(...ps: PrinterProfile[]) {
  for (const p of ps) await repo.printers.save(p)
}

const renderScreen = () => render(<MemoryRouter><PrintersScreen /></MemoryRouter>)

test('sem status e sem agente: Sem agente configurado', async () => {
  await seed(prof('p1', 'Neptune'))
  renderScreen()
  expect(await screen.findByText('Sem agente configurado')).toBeInTheDocument()
})

test('agentes não carregaram por falta de internet: não diz "Sem agente configurado"', async () => {
  await seed(prof('p1', 'Neptune'))
  m.agentsError = 'Não consegui carregar os agentes. Confira a internet.'
  renderScreen()
  expect(await screen.findByRole('alert')).toHaveTextContent('Não consegui carregar os agentes. Confira a internet.')
  expect(within(await screen.findByTestId('printer-card')).getByText('Não consegui carregar os agentes. Confira a internet.')).toBeInTheDocument()
  expect(screen.queryByText('Sem agente configurado')).toBeNull()
})

test('sem internet: o cartão explica em vez de dizer "Sem agente configurado"', async () => {
  await seed(prof('p1', 'Neptune'))
  m.agentsOnline = false
  renderScreen()
  expect(await screen.findByText('Sem internet: o estado aparece quando a conexão voltar.')).toBeInTheDocument()
  expect(screen.queryByText('Sem agente configurado')).toBeNull()
})

test('cartão mostra estado, progresso, restante, temperaturas, foto e há X s', async () => {
  await seed(prof('p1', 'Neptune'))
  m.agents = [agent(['p1'])]
  m.statuses = new Map([['p1', status({
    state: 'printing', progress: 0.42, fileName: 'peça.gcode', remainingS: 3900, nozzle: 211.6, nozzleTarget: 215, bed: 60, bedTarget: 60,
    snapshotPath: 'u/p1/latest.jpg', updatedAt: new Date(Date.now() - 12_000).toISOString(),
  })]])
  renderScreen()
  expect(await screen.findByText('Imprimindo')).toBeInTheDocument()
  expect(screen.getByText('peça.gcode')).toBeInTheDocument()
  expect(screen.getByRole('progressbar', { name: 'Progresso de Neptune' })).toHaveAttribute('aria-valuenow', '42')
  expect(screen.getByText('Restam 1h 05min')).toBeInTheDocument()
  expect(screen.getByText('Bico 212/215 °C')).toBeInTheDocument()
  expect(screen.getByText('Mesa 60/60 °C')).toBeInTheDocument()
  expect(screen.getByText(/^há 1[2-3] s$/)).toBeInTheDocument()
  const img = await screen.findByAltText('Última foto da impressora')
  expect(img.getAttribute('src')).toMatch(/^https:\/\/s\/x\.jpg\?token=1&v=/)
  expect(m.snapshotUrl).toHaveBeenCalledWith('u/p1/latest.jpg')
})

test('ordem: imprimindo, ociosa, offline, sem status; offline esmaecido', async () => {
  await seed(prof('p1', 'A-off'), prof('p2', 'B-idle'), prof('p3', 'C-print'), prof('p4', 'D-none'))
  m.agents = [agent(['p1', 'p2', 'p3', 'p4'])]
  m.statuses = new Map([
    ['p1', status({ printerId: 'p1', state: 'offline' })],
    ['p2', status({ printerId: 'p2', state: 'idle' })],
    ['p3', status({ printerId: 'p3', state: 'printing', progress: 0.1 })],
  ])
  renderScreen()
  await waitFor(() => expect(screen.getAllByTestId('printer-card')).toHaveLength(4))
  const cards = screen.getAllByTestId('printer-card')
  expect(cards.map((c) => within(c).getByText(/^[A-D]-/).textContent)).toEqual(['C-print', 'B-idle', 'A-off', 'D-none'])
  expect(cards[2]).toHaveClass('opacity-60')
  expect(cards[3]).toHaveClass('opacity-60')
  expect(within(cards[3]).getByText('Aguardando status…')).toBeInTheDocument()
})

test('status velho (> 150 s) aparece como Offline e vai para o fim da lista', async () => {
  await seed(prof('p1', 'Velha'), prof('p2', 'Nova'))
  m.agents = [agent(['p1', 'p2'])]
  m.statuses = new Map([
    ['p1', status({ printerId: 'p1', state: 'printing', progress: 0.5, updatedAt: new Date(Date.now() - 200_000).toISOString() })],
    ['p2', status({ printerId: 'p2', state: 'idle' })],
  ])
  render(<MemoryRouter><PrintersScreen /></MemoryRouter>)
  await waitFor(() => expect(screen.getAllByTestId('printer-card')).toHaveLength(2))
  const cards = screen.getAllByTestId('printer-card')
  expect(within(cards[0]).getByText('Nova')).toBeInTheDocument()
  expect(within(cards[1]).getByText('Velha')).toBeInTheDocument()
  expect(within(cards[1]).getByText('Offline')).toBeInTheDocument()
  expect(within(cards[1]).queryByRole('progressbar')).not.toBeInTheDocument()
})

test('alerta aberto: cartão com borda vermelha e selo Possível falha', async () => {
  await seed(prof('p1', 'Neptune'), prof('p2', 'Ender'))
  m.agents = [agent(['p1', 'p2'])]
  m.statuses = new Map([['p1', status({})], ['p2', status({ printerId: 'p2' })]])
  m.open = [{ id: 'al', printerId: 'p1' }]
  renderScreen()
  await waitFor(() => expect(screen.getAllByTestId('printer-card')).toHaveLength(2))
  const cards = screen.getAllByTestId('printer-card')
  const neptune = cards.find((c) => c.textContent?.includes('Neptune'))!
  const ender = cards.find((c) => c.textContent?.includes('Ender'))!
  await waitFor(() => expect(within(neptune).getByText('Possível falha')).toBeInTheDocument())
  expect(neptune.className).toContain('border-red-500')
  expect(within(ender).queryByText('Possível falha')).not.toBeInTheDocument()
})

test('FT8: card mostra o rolo carregado (só leitura) e some quando nada está marcado', async () => {
  const { seedTestData } = await import('../test/fixtures')
  const { createSpools, adjustSpool } = await import('../stock/stockService')
  const { marcar } = await import('./loads')
  await seedTestData(db)
  await seed(prof('p1', 'Neptune'))
  m.agents = [agent(['p1'])]
  m.statuses = new Map([['p1', status({})]])
  const { unmount } = renderScreen()
  await screen.findByText('Neptune')
  await new Promise((r) => setTimeout(r, 30))
  expect(screen.queryByTestId('card-load')).not.toBeInTheDocument()
  unmount()
  const [s] = await createSpools({ filamentId: 'seed-filament-pla', locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200 })
  await marcar('p1', 0, s.id)
  renderScreen()
  expect(await screen.findByTestId('card-load')).toHaveTextContent('R-001 · PLA Preto · 1.000 g')
  expect(screen.queryByText('rolo acabando')).not.toBeInTheDocument()
  await adjustSpool(s.id, 80)
  expect(await screen.findByText('rolo acabando')).toBeInTheDocument()
})

test('sem agente: o cartão inteiro abre a tela da impressora e diz que orçar funciona', async () => {
  await seed(prof('p1', 'Neptune'))
  renderScreen()
  const card = await screen.findByTestId('printer-card')
  const link = within(card).getByRole('link')
  expect(link).toHaveAttribute('href', '/impressora/p1')
  expect(link).toHaveTextContent('Neptune')
  expect(link).toHaveTextContent('Serve normalmente para orçar. Para ver o estado ao vivo, instale o agente no PC (veja em Config).')
})

test('Bambu Lab: não manda instalar o agente, diz que o ao vivo ainda não existe', async () => {
  await seed(prof('p1', 'Bambu Lab A1 Mini (exemplo)'))
  renderScreen()
  const card = await screen.findByTestId('printer-card')
  expect(card).toHaveTextContent('O acompanhamento ao vivo ainda não existe para Bambu Lab. Ela serve normalmente para orçar.')
  expect(card).not.toHaveTextContent('instale o agente')
  expect(within(card).getByRole('link')).toHaveAttribute('href', '/impressora/p1')
})

test('sem internet o cartão também abre a tela da impressora', async () => {
  await seed(prof('p1', 'Neptune'))
  m.agentsOnline = false
  renderScreen()
  const card = await screen.findByTestId('printer-card')
  expect(within(card).getByRole('link')).toHaveAttribute('href', '/impressora/p1')
})

test('botão "Adicionar ou editar impressoras" leva à seção de impressoras em Config', async () => {
  renderScreen()
  expect(await screen.findByRole('link', { name: 'Adicionar ou editar impressoras' })).toHaveAttribute('href', '/config?secao=impressoras')
})
