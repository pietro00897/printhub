const intFmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const kgFmt = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export const formatG = (g: number): string => `${intFmt.format(Math.round(g))} g`
export const formatKg = (g: number): string => `${kgFmt.format(g / 1000)} kg`
