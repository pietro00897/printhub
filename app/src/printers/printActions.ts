import type { FileRef, Part, Project } from '../domain/types'
import { getLocalFile } from '../files/fileStore'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import type { ParsedMaterial } from '../parser/types'

/** Peça -> Imprimindo; projeto Aprovado/Na fila -> Imprimindo. Projeto congelado fica como está. */
export function markPrinting(project: Project, partId: string | undefined): Project {
  if (project.status === 'delivered' || project.status === 'cancelled') return project
  const parts: Part[] = partId
    ? project.parts.map((p) => (p.id === partId && p.status !== 'printed' ? { ...p, status: 'printing' } : p))
    : project.parts
  const status = project.status === 'approved' || project.status === 'queued' ? 'printing' : project.status
  return { ...project, parts, status }
}

export interface PrintTools {
  /** Índices originais (base 0) das ferramentas que gastam filamento. */
  tools: number[]
  /** Maior índice usado + 1 (no mínimo 1): o tamanho do mapeamento de slots. */
  toolCount: number
}

/** O parser descarta as ferramentas com 0 g; `tool` guarda o índice original (sem ele, vale a posição). */
export function printTools(materials: ParsedMaterial[]): PrintTools {
  const tools = [...new Set(materials.map((m, i) => m.tool ?? i))].sort((a, b) => a - b)
  return { tools, toolCount: Math.max(1, ...tools.map((t) => t + 1)) }
}

/** Ferramentas do G-code. Lança se o arquivo não está neste aparelho. */
export async function readPrintTools(file: FileRef): Promise<PrintTools> {
  const stored = await getLocalFile(file.id)
  if (!stored) throw new Error('Arquivo não encontrado neste aparelho.')
  const parsed = await parseSlicedFile(new File([stored.data], file.name))
  return printTools(parsed.materials)
}

/** Quantas ferramentas o G-code usa (maior índice usado + 1; no mínimo 1). */
export async function readToolCount(file: FileRef): Promise<number> {
  return (await readPrintTools(file)).toolCount
}
