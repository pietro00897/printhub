import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Agent, Job, MarketSourceResult } from '../domain/types'
import { openExternal } from '../platform/openExternal'
import { MarketPanel } from './MarketPanel'

vi.mock('../platform/openExternal', () => ({ openExternal: vi.fn().mockResolvedValue(undefined) }))

const h = vi.hoisted(() => ({
  createMarketJob: vi.fn(),
  cancelJob: vi.fn(),
  watchers: [] as { id: string; cb: (job: unknown) => void; stop: ReturnType<typeof vi.fn> }[],
}))
vi.mock('../agents/jobsClient', () => ({
  createMarketJob: h.createMarketJob,
  cancelJob: h.cancelJob,
  watchJob: vi.fn((id: string, cb: (job: unknown) => void) => {
    const stop = vi.fn()
    h.watchers.push({ id, cb, stop })
    return stop
  }),
}))

const agent = (caps: string[]): Agent => ({
  id: 'a1', name: 'PC Casa A', locationId: null, platform: 'win32', version: '1', capabilities: caps, presets: {},
  paused: false, lastSeen: new Date().toISOString(), createdAt: '',
})
const job = (source: 'amazon' | 'shopee', patch: Partial<Job> = {}): Job => ({
  id: `job-${source}`, kind: 'market', status: 'queued', requires: `market:${source}`, payload: { source, keywords: 'vaso' },
  result: null, error: null, agentId: 'a1', attempts: 0, createdAt: '', claimedAt: null, heartbeatAt: null, finishedAt: null, ...patch,
})
const amazonOk: MarketSourceResult = { source: 'amazon', status: 'ok', summary: { minCents: 4000, medianCents: 6000, maxCents: 9000, count: 7 }, listings: [], fallbackUrl: 'https://amazon' }
const shopeeOk: MarketSourceResult = { source: 'shopee', status: 'ok', summary: { minCents: 2000, medianCents: 4000, maxCents: 6000, count: 9 }, listings: [], fallbackUrl: 'https://shopee' }

beforeEach(() => {
  vi.clearAllMocks()
  h.watchers.length = 0
  h.cancelJob.mockResolvedValue(undefined)
  h.createMarketJob.mockImplementation(async (source: 'amazon' | 'shopee') => job(source))
})

afterEach(() => vi.useRealTimers())

const results: MarketSourceResult[] = [
  { source: 'mercadolivre', status: 'ok', summary: { minCents: 3000, medianCents: 5000, maxCents: 8000, count: 12 }, listings: [{ title: 'Vaso X', priceCents: 4990, url: 'https://ml/x' }], fallbackUrl: 'https://ml' },
  { source: 'shopee', status: 'blocked', summary: null, listings: [], fallbackUrl: 'https://shopee.com.br/search?keyword=vaso' },
]

test('compara usando a descrição quando o campo está vazio', async () => {
  const search = vi.fn().mockResolvedValue(results)
  const onResults = vi.fn()
  render(<MarketPanel defaultKeywords="vaso" priceCents={7000} online search={search} onResults={onResults} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  expect(search).toHaveBeenCalledWith('3d vaso')
  expect(onResults).toHaveBeenCalledWith('3d vaso', results)
  expect(await screen.findByTestId('market-position')).toHaveTextContent('acima do mercado')
  expect(screen.getByText(/12 anúncios/)).toBeInTheDocument()
})

test('Shopee bloqueada mostra o botão Ver na Shopee', async () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Ver na Shopee' }))
  expect(openExternal).toHaveBeenCalledWith('https://shopee.com.br/search?keyword=vaso')
})

test('offline desabilita a comparação', () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online={false} search={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Comparar' })).toBeDisabled()
  expect(screen.getByText('Comparação precisa de internet.')).toBeInTheDocument()
})

test('agente online: a Amazon aparece buscando e chega depois, e é salva', async () => {
  const onSourceResult = vi.fn()
  const onResults = vi.fn()
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} onResults={onResults} onSourceResult={onSourceResult} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  expect(await screen.findByText('Buscando no agente PC Casa A…')).toBeInTheDocument()
  expect(h.createMarketJob).toHaveBeenCalledWith('amazon', '3d vaso')
  expect(onResults).toHaveBeenCalledWith('3d vaso', results)
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  act(() => h.watchers[0].cb(job('amazon', { status: 'done', result: amazonOk })))
  expect(await screen.findByText(/7 anúncios/)).toBeInTheDocument()
  expect(screen.queryByText('Buscando no agente PC Casa A…')).toBeNull()
  expect(onSourceResult).toHaveBeenCalledWith('3d vaso', amazonOk)
  // mediana de ML (5000) e Amazon (6000) entra no indicador
  expect(screen.getByTestId('market-position')).toHaveTextContent('mediana R$ 55,00')
  expect(h.watchers[0].stop).toHaveBeenCalled()
})

test('sem agente: a Amazon mostra só o link Ver na Amazon', async () => {
  render(<MarketPanel defaultKeywords="suporte fone" priceCents={5000} online agents={[]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Ver na Amazon' }))
  expect(openExternal).toHaveBeenCalledWith('https://www.amazon.com.br/s?k=3d%20suporte%20fone')
  expect(h.createMarketJob).not.toHaveBeenCalled()
})

test('Shopee bloqueada é substituída pelo resultado do job', async () => {
  const onSourceResult = vi.fn()
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:shopee'])]} search={vi.fn().mockResolvedValue(results)} onSourceResult={onSourceResult} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  expect(await screen.findByText('Buscando no agente PC Casa A…')).toBeInTheDocument()
  expect(h.createMarketJob).toHaveBeenCalledTimes(1)
  expect(h.createMarketJob).toHaveBeenCalledWith('shopee', '3d vaso')
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  act(() => h.watchers[0].cb(job('shopee', { status: 'done', result: shopeeOk })))
  expect(await screen.findByText(/9 anúncios/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Ver na Shopee' })).toBeNull()
  expect(onSourceResult).toHaveBeenCalledWith('3d vaso', shopeeOk)
})

test('Shopee não bloqueada não cria job; falha do job da Amazon mostra o link', async () => {
  const okResults = [results[0], shopeeOk]
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon', 'market:shopee'])]} search={vi.fn().mockResolvedValue(okResults)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  expect(h.createMarketJob).toHaveBeenCalledTimes(1)
  act(() => h.watchers[0].cb(job('amazon', { status: 'failed', error: 'x' })))
  expect(await screen.findByRole('button', { name: 'Ver na Amazon' })).toBeInTheDocument()
})

test('desmontar encerra os watchers dos jobs', async () => {
  const { unmount } = render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  unmount()
  expect(h.watchers[0].stop).toHaveBeenCalled()
})

test('nova busca cancela o job da Amazon ainda pendente', async () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  expect(h.cancelJob).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  expect(h.cancelJob).toHaveBeenCalledWith('job-amazon')
  expect(h.watchers[0].stop).toHaveBeenCalled()
})

test('desmontar cancela os jobs pendentes; job já terminado não é cancelado', async () => {
  const { unmount } = render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  unmount()
  expect(h.cancelJob).toHaveBeenCalledWith('job-amazon')

  h.cancelJob.mockClear()
  h.watchers.length = 0
  const second = render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  act(() => h.watchers[0].cb(job('amazon', { status: 'done', result: amazonOk })))
  second.unmount()
  expect(h.cancelJob).not.toHaveBeenCalled()
})

test('job criado depois de uma nova busca é cancelado na hora', async () => {
  let release: (j: Job) => void = () => {}
  h.createMarketJob.mockImplementationOnce(() => new Promise<Job>((r) => (release = r)))
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Comparar' }))
  await act(async () => release(job('amazon', { id: 'tardio' })))
  expect(h.cancelJob).toHaveBeenCalledWith('tardio')
})

test('timeout de 2 min: Amazon vira link e o job é cancelado', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  expect(screen.getByText('Buscando no agente PC Casa A…')).toBeInTheDocument()
  await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60 * 1000) })
  expect(h.cancelJob).toHaveBeenCalledWith('job-amazon')
  expect(h.watchers[0].stop).toHaveBeenCalled()
  expect(screen.queryByText('Buscando no agente PC Casa A…')).toBeNull()
  expect(screen.getByRole('button', { name: 'Ver na Amazon' })).toBeInTheDocument()
})

test('timeout de 2 min na Shopee: continua bloqueada com o link', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:shopee'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60 * 1000) })
  expect(h.cancelJob).toHaveBeenCalledWith('job-shopee')
  expect(screen.queryByText('Buscando no agente PC Casa A…')).toBeNull()
  expect(screen.getByText('Busca automática bloqueada.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Ver na Shopee' })).toBeInTheDocument()
})

test('antes dos 2 min o job segue pendente e não é cancelado', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online agents={[agent(['market:amazon'])]} search={vi.fn().mockResolvedValue(results)} />)
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Comparar' }))
  await waitFor(() => expect(h.watchers).toHaveLength(1))
  await act(async () => { await vi.advanceTimersByTimeAsync(119_000) })
  expect(h.cancelJob).not.toHaveBeenCalled()
  expect(screen.getByText('Buscando no agente PC Casa A…')).toBeInTheDocument()
})

test('o painel diz o que compara', () => {
  render(<MarketPanel defaultKeywords="vaso" priceCents={5000} online search={vi.fn()} />)
  expect(screen.getByRole('region', { name: 'Comparar com preços de mercado' })).toHaveTextContent('Mercado Livre')
})
