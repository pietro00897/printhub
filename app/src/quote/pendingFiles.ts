/**
 * Passagem em memória dos arquivos baixados na tela "Fatiados recentes" para o orçamento novo.
 * Fica fora do histórico do navegador de propósito: recarregar a página não reabre a importação.
 */
let pending: File[] = []

export function setPendingFiles(files: File[]) {
  pending = files
}
/** Lê sem consumir (seguro com o StrictMode); quem usa chama `clearPendingFiles` num efeito. */
export function peekPendingFiles(): File[] {
  return pending
}
export function clearPendingFiles() {
  pending = []
}
