import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Agent } from '../domain/types'
import { AgentModeProvider } from './agentMode'
import { useHasAgent } from './agentModeContext'

function Show() {
  return <p data-testid="mode">{useHasAgent() ? 'com agente' : 'simples'}</p>
}

beforeEach(() => localStorage.clear())

test('sem provedor vale "com agente" (tudo aparece, como antes)', () => {
  render(<Show />)
  expect(screen.getByTestId('mode')).toHaveTextContent('com agente')
})

test('conta sem agente fica no modo simples; com agente, não', async () => {
  const { unmount } = render(<AgentModeProvider userId="u1" load={async () => []}><Show /></AgentModeProvider>)
  expect(screen.getByTestId('mode')).toHaveTextContent('simples')
  unmount()
  render(<AgentModeProvider userId="u2" load={async () => [{ id: 'a' } as Agent]}><Show /></AgentModeProvider>)
  await waitFor(() => expect(screen.getByTestId('mode')).toHaveTextContent('com agente'))
})

test('erro de rede mantém a última resposta guardada da conta', async () => {
  localStorage.setItem('printhub:hasAgent:u1', '1')
  const load = vi.fn(async () => { throw new Error('rede') })
  render(<AgentModeProvider userId="u1" load={load}><Show /></AgentModeProvider>)
  await waitFor(() => expect(load).toHaveBeenCalled())
  expect(screen.getByTestId('mode')).toHaveTextContent('com agente')
})

test('guarda a resposta por conta', async () => {
  render(<AgentModeProvider userId="u3" load={async () => [{ id: 'a' } as Agent]}><Show /></AgentModeProvider>)
  await waitFor(() => expect(localStorage.getItem('printhub:hasAgent:u3')).toBe('1'))
  expect(localStorage.getItem('printhub:hasAgent:u1')).toBeNull()
})

test('consulta uma vez ao abrir (não repete a cada render)', async () => {
  const load = vi.fn(async () => [] as Agent[])
  render(<AgentModeProvider userId="u4" load={load}><Show /></AgentModeProvider>)
  await waitFor(() => expect(load).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 50))
  expect(load).toHaveBeenCalledTimes(1)
})
