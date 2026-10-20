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
  offline: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  idle: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  printing: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  paused: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  finished: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300',
  error: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
}
