export type Tone = 'neutral' | 'ok' | 'bad' | 'gold' | 'warn'

export const toneCls: Record<Tone, string> = {
  neutral: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300',
  ok: 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300',
  bad: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
  gold: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  warn: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
}

