import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { SyncContext } from '../app/syncContext'
import { db } from '../db/db'
import { LogoutSection } from './LogoutSection'

beforeEach(async () => {
  await db.clients.clear()
})

function renderWith(requestSync: () => Promise<void>, onLogout = vi.fn()) {
  render(
    <SyncContext.Provider value={{ status: 'idle', requestSync }}>
      <LogoutSection onLogout={onLogout} waitMs={1} />
    </SyncContext.Provider>,
  )
  return onLogout
}

test('sem alteração pendente sai direto', async () => {
  const onLogout = renderWith(() => Promise.resolve())
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  await vi.waitFor(() => expect(onLogout).toHaveBeenCalledOnce())
})

test('com alteração que não subiu avisa antes de sair', async () => {
  await db.clients.put({ id: 'c1', name: 'Ana', updatedAt: '', deleted: false, dirty: 1 } as never)
  const onLogout = renderWith(() => Promise.resolve())
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('ainda não foi enviada')
  expect(onLogout).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Enviar agora e sair' }))
  expect(await screen.findByText(/Ainda não deu para enviar/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Sair mesmo assim' }))
  await vi.waitFor(() => expect(onLogout).toHaveBeenCalledOnce())
})

test('se o envio funciona na segunda tentativa, sai', async () => {
  await db.clients.put({ id: 'c1', name: 'Ana', updatedAt: '', deleted: false, dirty: 1 } as never)
  let calls = 0
  const onLogout = renderWith(async () => {
    calls++
    if (calls > 1) await db.clients.update('c1', { dirty: 0 } as never)
  })
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Enviar agora e sair' }))
  await vi.waitFor(() => expect(onLogout).toHaveBeenCalledOnce())
})

test('espera a sincronização que já estava rodando antes de avisar', async () => {
  await db.clients.put({ id: 'c1', name: 'Ana', updatedAt: '', deleted: false, dirty: 1 } as never)
  // a sincronização em andamento termina um pouco depois do pedido
  setTimeout(() => void db.clients.update('c1', { dirty: 0 } as never), 5)
  const onLogout = renderWith(() => Promise.resolve())
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  await vi.waitFor(() => expect(onLogout).toHaveBeenCalledOnce())
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
