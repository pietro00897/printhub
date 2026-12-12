import { render, screen, fireEvent } from '@testing-library/react'
import { expect, test } from 'vitest'
import { SlicedFileRow } from './SlicedFileRow'
import type { SlicedFile } from './slicedClient'

const now = new Date(2026, 11, 12, 16, 0)
const base: SlicedFile = {
  id: 'a', agentId: null, source: 'flash-studio', fileName: 'Suporte_v3.gcode', projectName: 'Suporte headset v3', storagePath: 'u/a', thumbPath: 't',
  materials: [{ tool: 0, grams: 30, type: 'PLA', colorHex: '#ff0000' }, { tool: 1, grams: 22, type: 'PLA', colorHex: '#00ff00' }],
  hours: 3.2, printerModel: 'Flashforge AD5X', warnings: [], sizeBytes: 1, createdAt: new Date(2026, 11, 12, 14, 32).toISOString(),
}
const r = (f: Partial<SlicedFile> = {}, thumb?: string, extra = {}) =>
  render(<SlicedFileRow file={{ ...base, ...f }} thumbUrl={thumb} now={now} {...extra} />)

test('linha completa', () => {
  const { container } = r({}, 'http://t/a')
  expect(screen.getByText('Suporte headset v3')).toBeInTheDocument()
  expect(screen.getByText('52 g · 3h12 · 2 cores')).toBeInTheDocument()
  expect(screen.getByText('Flashforge AD5X · Flash Studio ·', { exact: false })).toBeInTheDocument()
  expect(screen.getByText('hoje, 14:32')).toHaveAttribute('datetime', base.createdAt)
  expect(container.querySelector('img')).toHaveAttribute('src', 'http://t/a')
  expect(container.querySelector('img')).toHaveAttribute('alt', '')
})

test('sem miniatura mostra a extensao', () => {
  const { container } = r({}, undefined)
  expect(container.querySelector('img')).toBeNull()
  expect(screen.getByText('GCODE')).toBeInTheDocument()
})

test('miniatura que falha vira extensao', () => {
  const { container } = r({}, 'http://t/a')
  fireEvent.error(container.querySelector('img')!)
  expect(container.querySelector('img')).toBeNull()
  expect(screen.getByText('GCODE')).toBeInTheDocument()
})

test('nome longo com quebra em ate 2 linhas', () => {
  r({ projectName: 'x'.repeat(115) })
  expect(screen.getByText('x'.repeat(115))).toHaveClass('line-clamp-2')
})

test('varios filamentos: uma bolinha por cor; sem cor nao desenha', () => {
  const { container } = r({ materials: [...base.materials, { tool: 2, grams: 1, type: null, colorHex: null }] })
  expect(container.querySelectorAll('span[style*="background"]')).toHaveLength(2)
  expect(screen.getByText('53 g · 3h12 · 3 cores')).toBeInTheDocument()
})

test('moonraker, impressora ausente e origem desconhecida', () => {
  r({ source: 'moonraker', printerModel: 'Neptune 4 Max' })
  expect(screen.getByText('Neptune 4 Max · Moonraker ·', { exact: false })).toBeInTheDocument()
})
test('sem impressora omite o trecho; origem vazia = Pasta', () => {
  r({ source: '', printerModel: null })
  expect(screen.getByText('Pasta ·', { exact: false })).toBeInTheDocument()
})

test('avisos: ate 2 e +N', () => {
  r({ warnings: ['a', 'b', 'c', 'd'] })
  expect(screen.getByText('a')).toBeInTheDocument()
  expect(screen.getByText('b')).toBeInTheDocument()
  expect(screen.queryByText('c')).toBeNull()
  expect(screen.getByText('+2 avisos')).toBeInTheDocument()
})

test('slots leading e trailing', () => {
  r({}, undefined, { leading: <i data-testid="l" />, trailing: <i data-testid="t" /> })
  expect(screen.getByTestId('l')).toBeInTheDocument()
  expect(screen.getByTestId('t')).toBeInTheDocument()
})
