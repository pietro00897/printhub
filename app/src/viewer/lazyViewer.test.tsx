import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Suspense } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ViewerBoundary } from './lazyViewer'
import { retryableLazy } from './retryableLazy'

function Hello({ name }: { name: string }) {
  return <p>olá {name}</p>
}

describe('ViewerBoundary + retryableLazy', () => {
  it('mostra o alerta com o botão focado quando o pedaço não baixa', async () => {
    const loader = vi.fn().mockRejectedValue(new Error('rede'))
    const Lazy = retryableLazy<{ name: string }>(loader)
    render(
      <ViewerBoundary>
        <Suspense fallback={<p role="status">carregando</p>}>
          <Lazy name="Ana" />
        </Suspense>
      </ViewerBoundary>,
    )
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível abrir o visualizador. Verifique a conexão e tente de novo.')
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toHaveFocus()
  })

  it('Tentar de novo refaz o import e renderiza o conteúdo', async () => {
    const loader = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValue({ default: Hello })
    const Lazy = retryableLazy<{ name: string }>(loader)
    render(
      <ViewerBoundary>
        <Suspense fallback={<p role="status">carregando</p>}>
          <Lazy name="Ana" />
        </Suspense>
      </ViewerBoundary>,
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('olá Ana')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('com onClose, o aviso tem Fechar para dispensar', async () => {
    const onClose = vi.fn()
    const Lazy = retryableLazy<{ name: string }>(vi.fn().mockRejectedValue(new Error('rede')))
    render(
      <ViewerBoundary onClose={onClose}>
        <Suspense fallback={<p role="status">carregando</p>}>
          <Lazy name="Ana" />
        </Suspense>
      </ViewerBoundary>,
    )
    await userEvent.click(await screen.findByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('sem onClose, não mostra Fechar (o modal já tem o seu)', async () => {
    const Lazy = retryableLazy<{ name: string }>(vi.fn().mockRejectedValue(new Error('rede')))
    render(
      <ViewerBoundary>
        <Suspense fallback={<p role="status">carregando</p>}>
          <Lazy name="Ana" />
        </Suspense>
      </ViewerBoundary>,
    )
    await screen.findByRole('alert')
    expect(screen.queryByRole('button', { name: 'Fechar' })).toBeNull()
  })
})
