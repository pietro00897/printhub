// Nomes de cor em pt-BR (e alguns em inglês) e a amostra aproximada de cada um.
// Usado pelo leitor de listas (estoque), pelo casamento de filamentos e pelo Catálogo.

export const COLORS: Array<{ names: string[]; hex: string }> = [
  { names: ['preto', 'preta', 'black'], hex: '#1a1a1a' },
  { names: ['branco', 'branca', 'white'], hex: '#f5f5f5' },
  { names: ['cinza claro', 'cinza clara'], hex: '#bdbdbd' },
  { names: ['cinza escuro', 'cinza escura', 'grafite'], hex: '#4a4a4a' },
  { names: ['cinza', 'gray', 'grey'], hex: '#808080' },
  { names: ['prata', 'prateado', 'prateada', 'silver'], hex: '#c0c0c0' },
  { names: ['vermelho', 'vermelha', 'red'], hex: '#d32f2f' },
  { names: ['vinho', 'bordo'], hex: '#7b1f35' },
  { names: ['azul claro', 'azul clara', 'celeste'], hex: '#64b5f6' },
  { names: ['azul escuro', 'azul escura', 'azul marinho'], hex: '#0d2b6b' },
  { names: ['azul', 'blue'], hex: '#1976d2' },
  { names: ['ciano', 'turquesa'], hex: '#00acc1' },
  { names: ['verde claro', 'verde clara'], hex: '#81c784' },
  { names: ['verde escuro', 'verde escura'], hex: '#1b5e20' },
  { names: ['verde', 'green'], hex: '#388e3c' },
  { names: ['amarelo', 'amarela', 'yellow'], hex: '#fdd835' },
  { names: ['laranja', 'orange'], hex: '#fb8c00' },
  { names: ['roxo', 'roxa', 'lilas', 'violeta', 'purple'], hex: '#7b1fa2' },
  { names: ['rosa', 'pink'], hex: '#f48fb1' },
  { names: ['marrom', 'castanho', 'brown'], hex: '#6d4c41' },
  { names: ['dourado', 'dourada', 'ouro', 'gold'], hex: '#d4af37' },
  { names: ['bege', 'creme'], hex: '#e6d5b8' },
  { names: ['natural'], hex: '#efe6d2' },
  { names: ['transparente', 'translucido', 'translucida', 'cristal'], hex: '#e8f1f5' },
]

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

const COLOR_BY_NAME = new Map<string, string>(COLORS.flatMap((c) => c.names.map((n) => [n, c.hex] as const)))

/** Amostra pelo nome exato da cor ("Branca", "azul claro"); undefined quando o nome não é conhecido. */
export const hexByName = (name: string): string | undefined => COLOR_BY_NAME.get(fold(name))

/**
 * Chave para comparar nomes de cor: sinônimos da tabela ("Branco", "branca", "White") dão a mesma chave;
 * nome fora da tabela vira o próprio texto sem acento/caixa.
 */
export function colorNameKey(name: string): string {
  const f = fold(name)
  const hit = COLORS.find((c) => c.names.includes(f))
  return hit ? `#${hit.names[0]}` : f
}

/** Amostra sugerida para um nome digitado: o nome inteiro, senão a cor mais específica citada nele ("Azul bebê" → azul). */
export function suggestHexForName(name: string): string | undefined {
  const f = fold(name)
  if (!f) return undefined
  const exact = COLOR_BY_NAME.get(f)
  if (exact) return exact
  const words = ` ${f} `
  let best: { len: number; hex: string } | undefined
  for (const c of COLORS) for (const n of c.names) if (words.includes(` ${n} `) && (!best || n.length > best.len)) best = { len: n.length, hex: c.hex }
  return best?.hex
}

export type ColorNameRelation = 'same' | 'related' | 'other'

/**
 * Compara dois nomes de cor. "same": o mesmo nome (ou sinônimo da tabela). "related": um é o outro com mais palavras
 * ("Branco" x "Branco neve", "Azul" x "Azul claro"): pode ser o mesmo, a pessoa decide. "other": cores diferentes.
 */
export function colorNameRelation(a: string, b: string): ColorNameRelation {
  const ka = colorNameKey(a)
  const kb = colorNameKey(b)
  if (ka === kb) return 'same'
  const fa = fold(a)
  const fb = fold(b)
  return fa.startsWith(`${fb} `) || fb.startsWith(`${fa} `) ? 'related' : 'other'
}
