import { Link } from 'react-router-dom'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { EmptyState, errorCls, noticeCls } from '../ui/layout'
import type { SlicedStatus } from './useSlicedFiles'

const SLICED_TEXTS = {
  loading: 'Carregando fatiados…',
  empty: 'Nenhum fatiado ainda. Eles aparecem aqui sozinhos quando o agente do PrintHub está rodando no seu computador: é só fatiar no seu fatiador (OrcaSlicer, Bambu Studio, Flash Studio…).',
  emptyShort: 'Nenhum fatiado ainda. Eles aparecem aqui quando o agente do PrintHub está rodando no seu computador.',
  offline: 'Sem internet. Os fatiados ficam na nuvem: a lista volta sozinha quando a conexão voltar.',
  error: 'Não consegui carregar os fatiados.',
}

function SkeletonRow() {
  const bar = 'rounded bg-zinc-200 motion-safe:animate-pulse dark:bg-zinc-800'
  return (
    <div aria-hidden="true" className="flex items-start gap-x-3 px-4 py-3">
      <div className={`size-14 shrink-0 rounded-lg md:size-16 ${bar}`} />
      <div className="min-w-0 flex-1 space-y-2 pt-1">
        <div className={`h-4 w-2/3 ${bar}`} />
        <div className={`h-3.5 w-1/3 ${bar}`} />
        <div className={`h-3.5 w-1/2 ${bar}`} />
      </div>
    </div>
  )
}

/** Faixa de offline/erro; usada também acima da lista quando a atualização falha. */
export function SlicedNotice({ kind, error, reload }: { kind: 'offline' | 'error'; error: string | null; reload: () => void }) {
  const retry = <button type="button" onClick={reload} className={secondaryButtonCls}>Tentar de novo</button>
  if (kind === 'offline') {
    return (
      <div role="status" className={`${noticeCls} flex flex-wrap items-center gap-x-4 gap-y-2`}>
        <p className="min-w-0 flex-[1_1_16rem]">{SLICED_TEXTS.offline}</p>
        {retry}
      </div>
    )
  }
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-zinc-300 p-4 dark:border-zinc-700">
      <p className={`${errorCls} min-w-0 flex-[1_1_16rem]`}>{error || SLICED_TEXTS.error}</p>
      {retry}
    </div>
  )
}

/** Vistas dos estados sem lista. `ready` não desenha nada. `short` usa o vazio curto (seletor). */
export function SlicedStates({ status, error, reload, short }: { status: SlicedStatus; error: string | null; reload: () => void; short?: boolean }) {
  switch (status) {
    case 'loading':
      return (
        <div>
          <p role="status" className="sr-only">{SLICED_TEXTS.loading}</p>
          <div className="divide-y divide-zinc-300 rounded-xl border border-zinc-300 dark:divide-zinc-700 dark:border-zinc-700" aria-hidden="true">
            <SkeletonRow /><SkeletonRow /><SkeletonRow />
          </div>
        </div>
      )
    case 'empty':
      return (
        <EmptyState action={<button type="button" onClick={reload} className={buttonCls}>Atualizar</button>}>
          {short ? SLICED_TEXTS.emptyShort : SLICED_TEXTS.empty}
        </EmptyState>
      )
    case 'offline':
      return <SlicedNotice kind="offline" error={error} reload={reload} />
    case 'error':
      return <SlicedNotice kind="error" error={error} reload={reload} />
    case 'signed-out':
      return (
        <EmptyState>
          Entre na sua conta para ver os fatiados. Saia e entre de novo em{' '}
          <Link to="/config" className="font-semibold text-orange-700 underline dark:text-orange-300">Config</Link>.
        </EmptyState>
      )
    default:
      return null
  }
}
