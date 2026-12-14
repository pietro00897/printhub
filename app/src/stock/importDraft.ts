import type { PreviewRow } from './importPreview'

// Rascunho do "Lançar lista": vive só na aba (sessionStorage) e nunca grava no banco.

export const DRAFT_KEY = 'printhub:lancar-lista'

export interface ImportDraft {
  /** Texto já lido (para a linha "Texto colado · n linhas"). */
  text: string
  rows: PreviewRow[]
  /** Um por lote: repetir o lançamento com o mesmo id não duplica nada. */
  batchId: string
  headerNote: string
}

export function loadDraft(): ImportDraft | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const d = JSON.parse(raw) as Partial<ImportDraft>
    if (!d || typeof d.batchId !== 'string' || !Array.isArray(d.rows)) return null
    return { text: typeof d.text === 'string' ? d.text : '', rows: d.rows.map((r) => ({ ...r, uncertain: Array.isArray(r?.uncertain) ? r.uncertain : [] })), batchId: d.batchId, headerNote: typeof d.headerNote === 'string' ? d.headerNote : '' }
  } catch {
    return null
  }
}

export function saveDraft(d: ImportDraft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d))
  } catch {
    // sem armazenamento: a tela segue funcionando sem rascunho
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    // idem
  }
}
