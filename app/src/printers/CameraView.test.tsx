import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const m = vi.hoisted(() => ({ frame: null as null | { src: string; at: number }, live: vi.fn(), snapshotUrl: vi.fn() }))
vi.mock('./useLiveSnapshots', () => ({ useLiveSnapshots: (id: string, enabled: boolean) => { m.live(id, enabled); return m.frame } }))
vi.mock('./printersClient', () => ({ snapshotUrl: m.snapshotUrl }))

import { CameraView } from './CameraView'

beforeEach(() => {
  vi.useFakeTimers()
  m.frame = null
  m.live.mockClear()
  m.snapshotUrl.mockReset().mockResolvedValue('https://s/latest.jpg?t=1')
})
afterEach(() => vi.useRealTimers())

test('LAN carrega: Ao vivo (rede local) e o canal fica desligado', () => {
  render(<CameraView printerId="p1" lanUrl="http://192.168.0.5/stream" snapshotPath={null} />)
  fireEvent.load(screen.getByAltText('Câmera da impressora'))
  expect(screen.getByText('Ao vivo (rede local)')).toBeInTheDocument()
  expect(m.live).toHaveBeenLastCalledWith('p1', false)
  act(() => { vi.advanceTimersByTime(10_000) })
  expect(screen.getByText('Ao vivo (rede local)')).toBeInTheDocument()
})

test('LAN com erro cai para as fotos ao vivo', () => {
  render(<CameraView printerId="p1" lanUrl="http://x/stream" snapshotPath={null} />)
  fireEvent.error(screen.getByAltText('Câmera da impressora'))
  expect(m.live).toHaveBeenLastCalledWith('p1', true)
  expect(screen.queryByAltText('Câmera da impressora')).not.toBeInTheDocument()
})

test('LAN sem carregar em 3 s cai para as fotos ao vivo, com "Atualizado há N s"', () => {
  render(<CameraView printerId="p1" lanUrl="http://x/stream" snapshotPath={null} />)
  expect(m.live).toHaveBeenLastCalledWith('p1', false)
  m.frame = { src: 'data:image/jpeg;base64,AAA', at: Date.now() }
  act(() => { vi.advanceTimersByTime(3000) })
  expect(m.live).toHaveBeenLastCalledWith('p1', true)
  expect(screen.getByAltText('Foto ao vivo da impressora')).toHaveAttribute('src', 'data:image/jpeg;base64,AAA')
  expect(screen.getByText('Atualizado há 3 s')).toBeInTheDocument()
  act(() => { vi.advanceTimersByTime(2000) })
  expect(screen.getByText('Atualizado há 5 s')).toBeInTheDocument()
})

test('sem frame em 15 s mostra a última foto do bucket', async () => {
  render(<CameraView printerId="p1" lanUrl={null} snapshotPath="u/p1/latest.jpg" />)
  expect(m.live).toHaveBeenLastCalledWith('p1', true)
  expect(screen.getByText('Aguardando foto…')).toBeInTheDocument()
  await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
  expect(m.snapshotUrl).toHaveBeenCalledWith('u/p1/latest.jpg')
  expect(screen.getByAltText('Última foto da impressora')).toHaveAttribute('src', 'https://s/latest.jpg?t=1')
})

test('sem frame e sem foto no bucket: mensagem', async () => {
  render(<CameraView printerId="p1" lanUrl={null} snapshotPath={null} />)
  await act(async () => { await vi.advanceTimersByTimeAsync(15_000) })
  expect(screen.getByText('Sem imagem da câmera')).toBeInTheDocument()
})
