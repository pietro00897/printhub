import { normalizeText } from '../filaments/match'

/** Palavras da busca, sem acento e sem caixa: "3D Fila petg" = ["3d", "fila", "petg"]. */
export const searchWords = (q: string): string[] => normalizeText(q).split(' ').filter(Boolean)

/** O texto tem todas as palavras, em qualquer ordem. */
export const matchesWords = (text: string, words: string[]): boolean => {
  const hay = normalizeText(text)
  return words.every((w) => hay.includes(w))
}
