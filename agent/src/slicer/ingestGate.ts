import type { IngestInput, ProcessStatus, SlicedWatcher } from './watch'

/**
 * Entrega um arquivo ao vigia atual, esperando a troca de vigia em andamento.
 * Sem vigia, LANÇA: o puxador do Moonraker não pode avançar o marcador e perder o arquivo.
 */
export function createIngestGate(deps: { swap: () => Promise<void>; current: () => SlicedWatcher | null }): (input: IngestInput) => Promise<ProcessStatus> {
  return async (input) => {
    await deps.swap().catch(() => {})
    const w = deps.current()
    if (!w) throw new Error('o vigia de fatiados não está ativo')
    return w.ingestBuffer(input)
  }
}
