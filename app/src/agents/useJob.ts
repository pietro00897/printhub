import { useEffect, useState } from 'react'
import type { Job } from '../domain/types'
import { getJob, watchJob } from './jobsClient'

const isTerminal = (status: Job['status']) => status === 'done' || status === 'failed' || status === 'cancelled'

/** Acompanha um job; null/undefined = sem job. */
export function useJob(id: string | null | undefined): Job | null {
  const [state, setState] = useState<{ id: string; job: Job } | null>(null)
  useEffect(() => {
    if (!id) return
    let active = true
    // O getJob inicial pode chegar depois de uma atualização mais nova (Realtime): não deixa ele sobrescrever.
    let watched = false
    const apply = (job: Job) => {
      if (active) setState((prev) => (prev?.id === id && isTerminal(prev.job.status) && !isTerminal(job.status) ? prev : { id, job }))
    }
    void getJob(id).then((job) => { if (job && !watched) apply(job) }).catch(() => {})
    const unwatch = watchJob(id, (job) => {
      watched = true
      apply(job)
    })
    return () => {
      active = false
      unwatch()
    }
  }, [id])
  return id && state?.id === id ? state.job : null
}
