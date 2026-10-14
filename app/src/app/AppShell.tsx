import { NavLink, Outlet } from 'react-router-dom'
import { useAiAlerts } from '../printers/useAiAlerts'
import { usePendingDeductions } from '../printers/usePendingDeductions'

const LINKS: { to: string; label: string; short?: string; end: boolean }[] = [
  { to: '/', label: 'Orçamento', end: true },
  { to: '/orcamentos', label: 'Orçamentos', end: false },
  { to: '/projetos', label: 'Projetos', end: false },
  { to: '/estoque', label: 'Estoque', end: false },
  { to: '/impressoras', label: 'Impressoras', short: 'Impress.', end: false },
  { to: '/config', label: 'Config', end: false },
]

export function AppShell({ syncLabel }: { syncLabel?: string }) {
  const { open } = useAiAlerts()
  const alerts = open.length
  const pending = usePendingDeductions().length + alerts
  return (
    <div className="min-h-dvh bg-zinc-50 text-zinc-900 md:flex dark:bg-zinc-950 dark:text-zinc-100">
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-10 flex border-t border-zinc-200 bg-white md:static md:w-52 md:flex-col md:border-t-0 md:border-r md:p-3 dark:border-zinc-800 dark:bg-zinc-900"
      >
        {LINKS.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            aria-label={l.short ? l.label : undefined}
            className={({ isActive }) =>
              `flex-1 px-1 py-3 text-center text-xs whitespace-nowrap sm:text-sm md:flex-none md:rounded-lg md:px-2 md:text-left md:text-sm ${isActive ? 'font-semibold text-orange-600' : ''}`
            }
          >
            {l.short ? (
              <>
                <span className="md:hidden">{l.short}</span>
                <span className="hidden md:inline">{l.label}</span>
              </>
            ) : (
              l.label
            )}
            {l.to === '/impressoras' && pending > 0 && (
              <span
                aria-label={alerts > 0 ? `${pending} item(ns) pendente(s) nas impressoras` : `${pending} impressão(ões) para dar baixa`}
                className="ml-1 inline-block min-w-4 rounded-full bg-orange-600 px-1 text-center text-[10px] leading-4 font-semibold text-white"
              >
                {pending}
              </span>
            )}
          </NavLink>
        ))}
        {syncLabel && (
          <span role="status" className="hidden text-xs text-zinc-500 md:mt-auto md:block">
            {syncLabel}
          </span>
        )}
      </nav>
      {syncLabel && (
        <span
          role="status"
          className="fixed top-2 right-2 z-10 rounded-full bg-white/90 px-2 py-0.5 text-xs text-zinc-600 shadow md:hidden dark:bg-zinc-900/90 dark:text-zinc-300"
        >
          {syncLabel}
        </span>
      )}
      <main className="mx-auto w-full max-w-3xl p-4 pb-24 md:pb-4">
        <Outlet />
      </main>
    </div>
  )
}
