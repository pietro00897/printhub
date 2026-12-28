import { useLayoutEffect, useRef, type ComponentType } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { CalculatorIcon, DocumentIcon, FolderIcon, LayersMark, UsersIcon, PrinterIcon, SlicedIcon, SlidersIcon, SpoolIcon } from '../ui/icons'
import { useAiAlerts } from '../printers/useAiAlerts'
import { usePendingDeductions } from '../printers/usePendingDeductions'
import type { SyncStatus } from './syncContext'
import { FeedbackButton } from '../feedback/FeedbackButton'
import type { FeedbackInput, SendResult } from '../feedback/feedbackClient'

// `short`: rótulo da barra de baixo do celular (7 itens em 360px: cerca de 8 letras cabem).
const LINKS: { to: string; label: string; short?: string; railOnly?: boolean; agentOnly?: boolean; end: boolean; Icon: ComponentType<{ size?: number }> }[] = [
  { to: '/', label: 'Orçamento', short: 'Orçar', end: true, Icon: CalculatorIcon },
  { to: '/orcamentos', label: 'Orçamentos', short: 'Orçados', end: false, Icon: DocumentIcon },
  { to: '/fatiados', label: 'Fatiados', railOnly: true, agentOnly: true, end: false, Icon: SlicedIcon },
  { to: '/projetos', label: 'Projetos', end: false, Icon: FolderIcon },
  { to: '/clientes', label: 'Clientes', end: false, Icon: UsersIcon },
  { to: '/estoque', label: 'Estoque', end: false, Icon: SpoolIcon },
  { to: '/impressoras', label: 'Impressoras', short: 'Máquinas', end: false, Icon: PrinterIcon },
  { to: '/config', label: 'Config', end: false, Icon: SlidersIcon },
]

const DOT_RAIL: Record<SyncStatus, string> = {
  idle: 'bg-graphite-ok',
  syncing: 'animate-pulse bg-orange-300',
  error: 'bg-graphite-loss',
  offline: 'bg-graphite-muted',
}

const DOT_PAGE: Record<SyncStatus, string> = {
  idle: 'bg-success',
  syncing: 'animate-pulse bg-orange-700 dark:bg-orange-300',
  error: 'bg-danger',
  offline: 'bg-zinc-500',
}

// O "bico" dourado desliza até o item ativo: vertical no trilho, horizontal na barra inferior.
function useNozzle(path: string) {
  const listRef = useRef<HTMLUListElement>(null)
  const nozzleRef = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const place = () => {
      const list = listRef.current
      const nozzle = nozzleRef.current
      if (!list || !nozzle) return
      const active = list.querySelector<HTMLElement>('[aria-current="page"]')
      if (!active) {
        nozzle.style.opacity = '0'
        return
      }
      const lr = list.getBoundingClientRect()
      const ar = active.getBoundingClientRect()
      const mobile = !(window.matchMedia?.('(min-width: 768px)').matches ?? true)
      nozzle.style.transform = mobile
        ? `translate(${ar.left - lr.left + ar.width / 2 - 11}px, 0)`
        : `translate(0, ${ar.top - lr.top + ar.height / 2 - 10}px)`
      nozzle.style.opacity = '1'
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [path])
  return { listRef, nozzleRef }
}

export function AppShell({
  syncLabel,
  syncStatus = 'idle',
  sendFeedback,
  simple = false,
}: {
  syncLabel?: string
  syncStatus?: SyncStatus
  /** Quando presente, mostra o atalho "Reportar problema". */
  sendFeedback?: (input: FeedbackInput) => Promise<SendResult>
  /** Modo simples (conta sem agente): some o que só funciona com o agente, como "Fatiados". */
  simple?: boolean
}) {
  const { open } = useAiAlerts()
  const alerts = open.length
  const pending = usePendingDeductions().length + alerts
  const { pathname } = useLocation()
  const { listRef, nozzleRef } = useNozzle(pathname)
  // A tela de orçamento tem a placa de preço ao lado do formulário; a de lançar lista tem a tabela da prévia. As duas precisam de mais largura.
  const wide = pathname === '/' || pathname.startsWith('/orcamento/') || pathname === '/estoque/lancar'
  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-900 md:flex dark:bg-zinc-950 dark:text-zinc-100">
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-10 flex bg-rail pb-[env(safe-area-inset-bottom)] text-rail-ink md:sticky md:inset-x-auto md:top-0 md:h-dvh md:w-54 md:shrink-0 md:flex-col md:px-3 md:pt-5 md:pb-4"
      >
        <div className="hidden items-center gap-2.5 px-2.5 pb-[22px] text-lg font-bold tracking-tight [font-stretch:118%] md:flex">
          <LayersMark />
          PrintHub
        </div>
        <ul ref={listRef} className="relative grid w-full list-none grid-flow-col auto-cols-fr gap-0 p-0 md:grid-flow-row md:gap-0.5">
          <span
            ref={nozzleRef}
            aria-hidden="true"
            style={{ opacity: 0 }}
            className="pointer-events-none absolute top-0 left-0 h-[3px] w-[22px] rounded-sm bg-orange-300 transition-transform duration-[320ms] ease-[cubic-bezier(.16,1,.3,1)] md:h-5 md:w-1"
          />
          {LINKS.filter((l) => !(simple && l.agentOnly)).map((l) => (
            <li key={l.to} className={l.railOnly ? 'relative max-md:hidden' : 'relative'}>
              <NavLink
                to={l.to}
                end={l.end}
                aria-label={l.label}
                title={l.label}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center gap-[3px] min-h-11 px-0.5 py-2 text-[11px] whitespace-nowrap transition-colors hover:text-rail-ink md:flex-row md:justify-start md:gap-3 md:min-h-0 md:rounded-lg md:py-[9px] md:pr-2.5 md:pl-3.5 md:text-[14.5px] md:hover:bg-white/5 ${isActive ? 'font-semibold text-rail-ink md:bg-white/6' : 'text-graphite-muted'}`
                }
              >
                <l.Icon />
                {/* No celular, rótulo curto de 11px sob o ícone (levemente condensado); o nome inteiro fica no aria-label e no title. */}
                <span aria-hidden="true" className="max-w-full overflow-hidden text-ellipsis leading-[13px] [font-stretch:92%] md:hidden">{l.short ?? l.label}</span>
                <span className="max-md:hidden">{l.label}</span>
                {l.to === '/impressoras' && pending > 0 && (
                  <span
                    aria-label={alerts > 0 ? `${pending} item(ns) pendente(s) nas impressoras` : `${pending} impressão(ões) para dar baixa`}
                    className="absolute top-1 left-1/2 ml-3 min-w-[18px] rounded-full bg-orange-300 px-[5px] text-center text-[11px] leading-[18px] font-bold text-zinc-950 md:static md:ml-auto"
                  >
                    {pending}
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
        {sendFeedback && (
          <div className="mt-auto hidden md:block">
            <FeedbackButton send={sendFeedback} variant="rail" />
          </div>
        )}
        {syncLabel && (
          <span role="status" className={`${sendFeedback ? '' : 'mt-auto '}hidden items-center gap-2 p-2.5 text-[13px] text-graphite-muted md:flex`}>
            <span aria-hidden="true" className={`size-2 rounded-full transition-colors ${DOT_RAIL[syncStatus]}`} />
            {syncLabel}
          </span>
        )}
      </nav>
      <main className={`mx-auto w-full ${wide ? 'max-w-[1200px]' : 'max-w-3xl'} min-w-0 px-4 pt-[18px] pb-24 md:flex-1 md:px-10 md:py-8`}>
        {(syncLabel || sendFeedback) && (
          <div className="mb-3 flex items-center justify-between gap-3 md:hidden">
            {syncLabel ? (
              <p role="status" className="flex items-center gap-1.5 text-[13px] text-zinc-500">
                <span aria-hidden="true" className={`size-[7px] rounded-full transition-colors ${DOT_PAGE[syncStatus]}`} />
                {syncLabel}
              </p>
            ) : <span />}
            {sendFeedback && <FeedbackButton send={sendFeedback} variant="page" />}
          </div>
        )}
        <Outlet />
      </main>
    </div>
  )
}
