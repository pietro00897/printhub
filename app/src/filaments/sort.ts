import type { Filament } from '../domain/types'

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

/** Ordem das listas de filamento: como o nome aparece na tela ("PLA Branco (Voolt)"): material, cor e marca, em pt-BR. */
export function compareFilaments(a: Filament, b: Filament): number {
  return collator.compare(a.type, b.type) || collator.compare(a.colorName, b.colorName) || collator.compare(a.brand, b.brand)
}

export const sortFilaments = <T extends Filament>(fs: readonly T[]): T[] => [...fs].sort(compareFilaments)
