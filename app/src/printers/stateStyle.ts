import type { PrinterState } from '../domain/types'

export const STATE_LABELS: Record<PrinterState, string> = {
  offline: 'Offline',
  idle: 'Ociosa',
  printing: 'Imprimindo',
  paused: 'Pausada',
  finished: 'Terminou',
  error: 'Erro',
}

export const STATE_COLORS: Record<PrinterState, string> = {
  offline: 'bg-zinc-200 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
  idle: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  printing: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300',
  paused: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  finished: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
  error: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
}
