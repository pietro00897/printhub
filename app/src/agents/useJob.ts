import { useEffect, useState } from 'react'
import type { Job } from '../domain/types'
import { getJob, watchJob } from './jobsClient'

/** Acompanha um job; null/undefined = sem job. */
export function useJob(id: string | null | undefined): Job | null {
  const [state, setState] = useState<{ id: string; job: Job } | null>(null)
  useEffect(() => {
    if (!id) return
    let active = true
    const apply = (job: Job) => { if (active) setState({ id, job }) }
    void getJob(id).then((job) => { if (job) apply(job) }).catch(() => {})
    const unwatch = watchJob(id, apply)
    return () => {
      active = false
      unwatch()
    }
  }, [id])
  return id && state?.id === id ? state.job : null
}
