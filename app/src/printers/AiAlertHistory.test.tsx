import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { AiAlert } from '../domain/types'

vi.mock('./printersClient', () => ({ snapshotUrl: vi.fn().mockResolvedValue('https://s/t.jpg') }))

import { AiAlertHistory } from './AiAlertHistory'

const NOW = Date.parse('2026-10-14T12:00:00Z')
const a = (id: string, status: AiAlert['status'], resolvedBy: AiAlert['resolvedBy']): AiAlert => ({
  id, printerId: 'p1', createdAt: new Date(NOW - 600_000).toISOString(), score: 0.5, snapshotPath: 'u/p1/x.jpg', status, resolvedAt: null, resolvedBy,
})

test('vazio', () => {
  render(<AiAlertHistory alerts={[]} now={NOW} />)
  expect(screen.getByText('Nenhum alerta.')).toBeInTheDocument()
})

test('status em pt-BR, quem resolveu e miniatura', async () => {
  render(<AiAlertHistory alerts={[a('1', 'ignored', 'app'), a('2', 'auto_paused', 'agent'), a('3', 'paused', 'ntfy'), a('4', 'open', null)]} now={NOW} />)
  expect(screen.getByText('Ignorado · no app')).toBeInTheDocument()
  expect(screen.getByText('Pausada automaticamente · pelo agente')).toBeInTheDocument()
  expect(screen.getByText('Pausada · pelo ntfy')).toBeInTheDocument()
  expect(screen.getByText('Aberto')).toBeInTheDocument()
  expect(await screen.findAllByAltText('Miniatura do alerta')).toHaveLength(4)
})
