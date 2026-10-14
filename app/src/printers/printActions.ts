import type { FileRef, Part, Project } from '../domain/types'
import { getLocalFile } from '../files/fileStore'
import { parseSlicedFile } from '../parser/parseSlicedFile'

/** Peça -> Imprimindo; projeto Aprovado/Na fila -> Imprimindo. Projeto congelado fica como está. */
export function markPrinting(project: Project, partId: string | undefined): Project {
  if (project.status === 'delivered' || project.status === 'cancelled') return project
  const parts: Part[] = partId
    ? project.parts.map((p) => (p.id === partId && p.status !== 'printed' ? { ...p, status: 'printing' } : p))
    : project.parts
  const status = project.status === 'approved' || project.status === 'queued' ? 'printing' : project.status
  return { ...project, parts, status }
}

/** Quantas ferramentas o G-code usa (materiais do parse; no mínimo 1). Lança se o arquivo não está neste aparelho. */
export async function readToolCount(file: FileRef): Promise<number> {
  const stored = await getLocalFile(file.id)
  if (!stored) throw new Error('Arquivo não encontrado neste aparelho.')
  const parsed = await parseSlicedFile(new File([stored.data], file.name))
  return Math.max(1, parsed.materials.length)
}
