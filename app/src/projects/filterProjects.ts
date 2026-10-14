import { FROZEN_PROJECT_STATUSES, type Project, type ProjectStatus } from '../domain/types'

export type ProjectFilter = ProjectStatus | 'open' | 'all'

export function filterProjects(projects: Project[], term: string, status: ProjectFilter): Project[] {
  const t = term.trim().toLowerCase()
  return projects
    .filter((p) => {
      if (status === 'open' ? FROZEN_PROJECT_STATUSES.includes(p.status) : status !== 'all' && p.status !== status) return false
      return !t || p.name.toLowerCase().includes(t) || p.customer.toLowerCase().includes(t)
    })
    .sort((a, b) => {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate)
      if (!a.dueDate !== !b.dueDate) return a.dueDate ? -1 : 1
      return b.createdAt.localeCompare(a.createdAt)
    })
}
