import { Component, Suspense, useEffect, useRef, type ErrorInfo, type ReactNode } from 'react'
import { ChunkLoadError } from '../platform/loadChunk'
import { secondaryButtonCls } from '../ui/fields'
import { errorCls } from '../ui/layout'
import { resetFailedViewers, retryableLazy } from './retryableLazy'

function LoadFailed({ onRetry, onClose }: { onRetry: () => void; onClose?: () => void }) {
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => btn.current?.focus(), [])
  return (
    <div className="grid justify-items-start gap-2 p-4">
      <p role="alert" className={errorCls}>Não foi possível abrir o visualizador. Verifique a conexão e tente de novo.</p>
      <div className="flex flex-wrap gap-2">
        <button ref={btn} type="button" className={secondaryButtonCls} onClick={onRetry}>Tentar de novo</button>
        {onClose && <button type="button" className={secondaryButtonCls} onClick={onClose}>Fechar</button>}
      </div>
    </div>
  )
}

/** Com onClose, o aviso ganha "Fechar" (quando o próprio modal não carregou e não há o Fechar dele). */
export class ViewerBoundary extends Component<{ children: ReactNode; onClose?: () => void }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(_e: Error, _i: ErrorInfo) {}
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    if (!(error instanceof ChunkLoadError)) throw error
    return <LoadFailed onClose={this.props.onClose} onRetry={() => {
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
    <ViewerBoundary onClose={props.onClose}>
      <Suspense fallback={<p role="status">Carregando visualizador…</p>}>
        <ViewerModalLazy {...props} />
      </Suspense>
    </ViewerBoundary>
  )
}
