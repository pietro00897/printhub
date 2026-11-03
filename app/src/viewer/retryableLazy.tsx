import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import { loadChunk } from '../platform/loadChunk'

const resetters = new Set<() => void>()

export const resetFailedViewers = () => resetters.forEach((reset) => reset())

/**
 * React.lazy memoriza a promise rejeitada. Aqui, o componente lazy que falhou é
 * recriado só quando o ViewerBoundary pede (Tentar de novo), e aí o import() é refeito.
 */
export function retryableLazy<P extends object>(loader: () => Promise<{ default: ComponentType<P> }>): ComponentType<P> {
  let failed = false
  const make = (): LazyExoticComponent<ComponentType<P>> =>
    lazy(() =>
      loadChunk(loader).catch((e) => {
        failed = true
        throw e
      }),
    )
  let current = make()
  resetters.add(() => {
    if (!failed) return
    failed = false
    current = make()
  })
  return function RetryableLazy(props: P) {
    const C = current as unknown as ComponentType<P>
    return <C {...props} />
  }
}
