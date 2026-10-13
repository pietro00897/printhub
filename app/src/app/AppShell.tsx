import { NavLink, Outlet } from 'react-router-dom'

const LINKS = [
  { to: '/', label: 'Orçamento', end: true },
  { to: '/orcamentos', label: 'Orçamentos', end: false },
  { to: '/filamentos', label: 'Filamentos', end: false },
  { to: '/config', label: 'Config', end: false },
]

export function AppShell({ syncLabel }: { syncLabel?: string }) {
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
            className={({ isActive }) =>
              `flex-1 px-2 py-3 text-center text-sm md:flex-none md:rounded-lg md:text-left ${isActive ? 'font-semibold text-orange-600' : ''}`
            }
          >
            {l.label}
          </NavLink>
        ))}
        {syncLabel && <span className="hidden text-xs text-zinc-500 md:mt-auto md:block">{syncLabel}</span>}
      </nav>
      <main className="mx-auto w-full max-w-3xl p-4 pb-24 md:pb-4">
        <Outlet />
      </main>
    </div>
  )
}
