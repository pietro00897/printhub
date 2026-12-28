import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import type { PrinterProfile, PrinterStatus } from '../domain/types'

const m = vi.hoisted(() => ({ agents: [] as unknown[], statuses: new Map<string, unknown>(), history: [] as unknown[], alerts: [] as Record<string, unknown>[] }))
vi.mock('./useAiAlerts', () => ({ useAiAlerts: () => ({ alerts: m.alerts, open: m.alerts.filter((a) => a.status === 'open') }), notifyAlertsChanged: vi.fn() }))
vi.mock('./aiClient', () => ({ ignoreAlert: vi.fn(), pauseFromAlert: vi.fn() }))
vi.mock('./printersClient', async (orig) => ({ ...(await orig<typeof import('./printersClient')>()), snapshotUrl: vi.fn().mockResolvedValue('https://s/a.jpg') }))
vi.mock('../agents/useAgents', () => ({ useAgents: () => ({ agents: m.agents, loading: false, error: null, online: true, refresh: vi.fn() }) }))
vi.mock('./usePrinterStatus', () => ({ usePrinterStatus: () => ({ statuses: m.statuses, loading: false, error: null }) }))
vi.mock('./usePrintHistory', () => ({ usePrintHistory: () => ({ history: m.history, loading: false, error: null }) }))
vi.mock('./CameraView', () => ({ CameraView: (p: { lanUrl: string | null }) => <div>camera {p.lanUrl}</div> }))
vi.mock('./PrinterControls', () => ({ PrinterControls: (p: { capabilities: string[] }) => <div>controls {p.capabilities.join(',')}</div> }))

import { PrinterDetail } from './PrinterDetail'

const prof = { id: 'p1', name: 'Neptune', powerW: 1, purchaseCents: 1, lifeHours: 1, maintenanceCentsPerHour: 0, createdAt: '', updatedAt: '', deletedAt: null } as unknown as PrinterProfile
const status: PrinterStatus = {
  printerId: 'p1', agentId: 'a1', state: 'printing', progress: 0.5, fileName: 'peça.gcode', elapsedS: 10, remainingS: 600, nozzle: 210, nozzleTarget: 215,
  bed: 60, bedTarget: 60, light: null, message: null, snapshotPath: null, aiState: 'off', aiScore: null, updatedAt: new Date().toISOString(),
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await repo.printers.save(prof)
  m.agents = [{ id: 'a1', name: 'PC', locationId: null, paused: false, lastSeen: new Date().toISOString(), printers: [{ printerId: 'p1', driver: 'moonraker', capabilities: ['pause', 'homeAxes'], cameraStreamUrl: 'http://cam/stream' }] }]
  m.statuses = new Map([['p1', status]])
  m.alerts = []
  m.history = [{ id: 'h1', printerId: 'p1', fileName: 'antiga.gcode', startedAt: '2026-10-14T10:00:00Z', finishedAt: '2026-10-14T11:05:00Z', result: 'completed', grams: [{ tool: 0, grams: 41.6 }], projectId: null, partId: null, deducted: true }]
})

const renderAt = (id: string) => render(
  <MemoryRouter initialEntries={[`/impressora/${id}`]}><Routes><Route path="impressora/:id" element={<PrinterDetail />} /></Routes></MemoryRouter>,
)

test('mostra cabeçalho, câmera, controles por capability e histórico', async () => {
  renderAt('p1')
  expect(await screen.findByText('Neptune')).toBeInTheDocument()
  expect(screen.getByText('Imprimindo')).toBeInTheDocument()
  expect(screen.getByText('50% · Restam 10min')).toBeInTheDocument()
  expect(screen.getByText('camera http://cam/stream')).toBeInTheDocument()
  expect(screen.getByText('controls pause,homeAxes')).toBeInTheDocument()
  expect(screen.getByText('antiga.gcode')).toBeInTheDocument()
  expect(screen.getByText('Concluída · 1h 05min · 42 g')).toBeInTheDocument()
})

test('impressora inexistente', async () => {
  renderAt('zzz')
  expect(await screen.findByText('Impressora não encontrada.')).toBeInTheDocument()
})

test('status com mais de 150 s sem atualizar aparece como Offline', async () => {
  m.statuses = new Map([['p1', { ...status, updatedAt: new Date(Date.now() - 200_000).toISOString() }]])
  renderAt('p1')
  expect(await screen.findByText('Neptune')).toBeInTheDocument()
  expect(screen.getByText('Offline')).toBeInTheDocument()
  expect(screen.queryByText('Imprimindo')).not.toBeInTheDocument()
})

test('selo da IA, banner do alerta aberto e histórico de alertas', async () => {
  m.statuses = new Map([['p1', { ...status, aiState: 'alert', aiScore: 0.72 }]])
  m.alerts = [
    { id: 'al1', printerId: 'p1', createdAt: new Date().toISOString(), score: 0.72, snapshotPath: null, status: 'open', resolvedAt: null, resolvedBy: null },
    { id: 'al0', printerId: 'p1', createdAt: new Date(Date.now() - 3_600_000).toISOString(), score: 0.5, snapshotPath: null, status: 'paused', resolvedAt: 'x', resolvedBy: 'ntfy' },
  ]
  renderAt('p1')
  expect(await screen.findByText('IA: alerta! · 0,72')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Pausar agora' })).toBeEnabled()
  expect(screen.getByRole('region', { name: 'Alertas da IA' })).toHaveTextContent('Pausada · pelo ntfy')
})

test('sem alerta aberto: nada de banner e selo desligado', async () => {
  renderAt('p1')
  expect(await screen.findByText('IA: desligada')).toBeInTheDocument()
  expect(screen.queryByText('Possível falha na impressão')).not.toBeInTheDocument()
})

test('FT8: seção de rolos carregados vem antes da câmera', async () => {
  renderAt('p1')
  const section = await screen.findByRole('region', { name: 'Rolos carregados' })
  const camera = await screen.findByText('camera http://cam/stream')
  expect(section.compareDocumentPosition(camera) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Marcar rolo no bico' })).toBeInTheDocument()
})

test('sem agente: explica que orçar funciona e leva a editar em Config', async () => {
  m.agents = []
  m.statuses = new Map()
  renderAt('p1')
  expect(await screen.findByText('Sem agente configurado')).toBeInTheDocument()
  expect(screen.getByText('Serve normalmente para orçar. Para ver o estado ao vivo, instale o agente no PC (veja em Config).')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Editar custos e nome' })).toHaveAttribute('href', '/config?editar=p1')
})

test('Bambu Lab sem agente: não manda instalar o agente', async () => {
  await repo.printers.save({ ...prof, name: 'Bambu Lab P1S' })
  m.agents = []
  m.statuses = new Map()
  renderAt('p1')
  expect(await screen.findByText('O acompanhamento ao vivo ainda não existe para Bambu Lab. Ela serve normalmente para orçar.')).toBeInTheDocument()
  expect(screen.queryByText('Sem agente configurado')).toBeNull()
})
