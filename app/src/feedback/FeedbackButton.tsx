import { useState } from 'react'
import { BugIcon } from '../ui/icons'
import { buildContext, type FeedbackInput, type SendResult } from './feedbackClient'
import { FeedbackDialog } from './FeedbackDialog'

/** Atalho para reportar problema: no trilho do PC e no topo da tela no celular. */
export function FeedbackButton({ send, variant }: { send: (input: FeedbackInput) => Promise<SendResult>; variant: 'rail' | 'page' }) {
  const [open, setOpen] = useState(false)
  const cls =
    variant === 'rail'
      ? 'flex w-full items-center gap-3 rounded-lg py-[9px] pr-2.5 pl-3.5 text-[14.5px] text-graphite-muted transition-colors hover:bg-white/5 hover:text-rail-ink'
      : 'inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-zinc-300 px-2.5 text-[13px] font-medium text-zinc-600 hover:bg-zinc-900/5 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-white/5'
  return (
    <>
      <button type="button" className={cls} onClick={() => setOpen(true)} title="Reportar problema ou ideia">
        <BugIcon size={variant === 'rail' ? 18 : 16} />
        Reportar problema
      </button>
      {open && <FeedbackDialog onClose={() => setOpen(false)} send={send} details={buildContext} />}
    </>
  )
}
