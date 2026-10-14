import { useLiveQuery } from 'dexie-react-hooks'
import { useParams } from 'react-router-dom'
import { repo } from '../db/repo'

// Placeholder: a Task 9 troca pela tela completa
export function ProjectScreen() {
  const id = useParams().id ?? ''
  const project = useLiveQuery(() => repo.projects.get(id), [id])
  if (project === undefined) return <p>Carregando…</p>
  return <h1 className="text-xl font-bold">{project.name || 'Sem nome'}</h1>
}
