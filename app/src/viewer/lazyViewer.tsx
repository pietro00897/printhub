import { Component, Suspense, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react'
import { ChunkLoadError } from '../platform/loadChunk'
import { secondaryButtonCls } from '../ui/fields'
import { errorCls } from '../ui/layout'
import { resetFailedViewers, retryableLazy } from './retryableLazy'

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => btn.current?.focus(), [])
  return (
    <div className="grid justify-items-start gap-2 p-4">
      <p role="alert" className={errorCls}>Não foi possível abrir o visualizador. Verifique a conexão e tente de novo.</p>
      <button ref={btn} type="button" className={secondaryButtonCls} onClick={onRetry}>Tentar de novo</button>
    </div>
  )
}

export class ViewerBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(_e: Error, _i: ErrorInfo) {}
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (!(error instanceof ChunkLoadError)) throw error
    return <LoadFailed onRetry={() => {
      resetFailedViewers()
      this.setState({ error: null })
    }} />
  }
}

const ViewerModalLazy = retryableLazy<import('./ViewerModal').ViewerModalProps>(() =>
  import('./ViewerModal').then((m) => ({ default: m.ViewerModal })),
)

/** Visualizador em tela cheia, carregado só no primeiro uso. */
export function LazyViewerModal(props: import('./ViewerModal').ViewerModalProps) {
  return (
    <ViewerBoundary>
      <Suspense fallback={<p role="status">Carregando visualizador…</p>}>
        <ViewerModalLazy {...props} />
      </Suspense>
    </ViewerBoundary>
  )
}
