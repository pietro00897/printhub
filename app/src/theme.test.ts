import { expect, test } from 'vitest'

// Cores vêm dos tokens de src/index.css; nada de hex fixo em classe ou style.
const files = import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

const EXCECOES: Record<string, string> = {
  'share/pdfStyles/': 'PDF é renderizado fora do DOM do app, sem as variáveis do tema',
  'viewer/renderModel.ts': 'cores do canvas/WebGL do visualizador',
  'viewer/GcodeViewer.tsx': 'cores do canvas/WebGL do visualizador',
  'quote/items.ts': 'DEFAULT_ITEM_COLOR é dado do item, não estilo',
  'db/seeds.ts': 'colorHex de filamentos são dados de semente',
  'filaments/FilamentsScreen.tsx': 'colorHex do filamento escolhido pelo usuário',
  'stock/SpoolScreen.tsx': 'fallback da cor do filamento (dado)',
  'stock/SpoolsTab.tsx': 'fallback da cor do filamento (dado)',
  'printers/LoadedSpools.tsx': 'fallback da cor do filamento (dado)',
  'printers/loadView.ts': 'fallback da cor do filamento (dado)',
  'filaments/colorNames.ts': 'dicionário nome de cor → colorHex do filamento (dado)',
  'stock/importPreview.ts': 'colorHex padrão do filamento novo (dado)',
  'support/SupportNudge.tsx': 'QR do Pix vira imagem; fundo claro fixo para o leitor do banco ler nos dois temas',
}

const PADROES = [/\[#[0-9a-fA-F]{3,8}\]/, /fill="#/, /['"]#[0-9a-fA-F]{3,8}['"]/]

test('componentes não usam cores hex fixas', () => {
  const achados: string[] = []
  for (const [path, src] of Object.entries(files)) {
    const rel = path.replace(/^\.\//, '')
    if (/\.test\.[tj]sx?$/.test(rel)) continue
    if (Object.keys(EXCECOES).some((e) => rel.startsWith(e))) continue
    src.split('\n').forEach((linha, i) => {
      if (PADROES.some((p) => p.test(linha))) achados.push(`${rel}:${i + 1}`)
    })
  }
  expect(achados).toEqual([])
})
