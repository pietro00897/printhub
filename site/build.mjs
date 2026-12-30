// Monta o site do PrintHub (página de apresentação + app instalável) numa pasta pronta para o GitHub Pages.
// Uso: node site/build.mjs <app/dist> <saída>
// O app precisa ter sido gerado com caminhos relativos: `npm run build -- --base=./` dentro de app/.
// Pix (opcional, por variável de ambiente): VITE_PIX_KEY, VITE_PIX_NAME, VITE_PIX_CITY.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
// O mesmo código Pix do app (o Node 22 lê TypeScript simples direto).
import { pixPayload } from '../app/src/support/pixPayload.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const [appDistArg, outArg] = process.argv.slice(2)
if (!appDistArg || !outArg) {
  console.error('Uso: node site/build.mjs <app/dist> <saída>')
  process.exit(1)
}
const appDist = resolve(appDistArg)
const out = resolve(outArg)
if (!existsSync(join(appDist, 'index.html'))) {
  console.error(`Não achei o app gerado em ${appDist}. Rode "npm run build -- --base=./" em app/.`)
  process.exit(1)
}

const read = (p) => readFileSync(p, 'utf8')
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

// 1) App e arquivos da página
cpSync(appDist, join(out, 'app'), { recursive: true })
cpSync(join(here, 'icons'), join(out, 'icons'), { recursive: true })
for (const f of ['landing.css', 'landing.js']) cpSync(join(here, f), join(out, f))

// 2) Fonte Archivo: a mesma que o app já baixou, sem CDN.
const appAssets = join(out, 'app', 'assets')
const cssFile = readdirSync(appAssets).find((f) => f.endsWith('.css'))
const fontFaces = cssFile
  ? (read(join(appAssets, cssFile)).match(/@font-face\{[^}]*\}/g) ?? []).map((rule) =>
      rule.replace(/url\(([^)]+)\)/g, (_m, u) => `url(app/assets/${basename(u.replace(/["']/g, ''))})`),
    )
  : []
const latinFont = readdirSync(appAssets).find((f) => /^archivo-latin-wdth/.test(f))
const fontsHtml = [
  latinFont ? `<link rel="preload" href="app/assets/${latinFont}" as="font" type="font/woff2" crossorigin />` : '',
  fontFaces.length ? `<style>${fontFaces.join('')}</style>` : '',
].join('\n    ')

// 3) Apoio por Pix (só aparece com a chave configurada)
const pixKey = (process.env.VITE_PIX_KEY ?? '').trim()
let pixHtml = ''
if (pixKey) {
  const require = createRequire(join(root, 'app', 'package.json'))
  const QRCode = require('qrcode')
  const code = pixPayload(pixKey, process.env.VITE_PIX_NAME || undefined, process.env.VITE_PIX_CITY || undefined)
  const svg = await QRCode.toString(code, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#22282e', light: '#fafbf8' } })
  pixHtml = `<section class="support-section" aria-labelledby="support-title">
        <h2 id="support-title">Apoie o PrintHub</h2>
        <div class="support">
          <div>
            <p>O PrintHub é grátis e feito por uma pessoa só. Se ele ajuda na sua oficina, um Pix de qualquer valor ajuda a mantê-lo no ar.</p>
            <code class="pix-code" id="pix-code">${escapeHtml(code)}</code>
            <button class="btn secondary" type="button" id="copy-pix">Copiar Pix copia e cola</button>
          </div>
          <div class="qr" role="img" aria-label="QR code do Pix">${svg}</div>
        </div>
      </section>`
}

writeFileSync(
  join(out, 'index.html'),
  read(join(here, 'index.html')).replace('<!-- FONTS -->', fontsHtml).replace('<!-- PIX -->', pixHtml),
)

// 4) Política de privacidade (o Google pede um link público para o login)
writeFileSync(join(out, 'privacidade.html'), privacyPage(read(join(root, 'docs', 'privacidade.md')), fontsHtml))
// A página inicial aponta para a política do próprio site
writeFileSync(
  join(out, 'index.html'),
  read(join(out, 'index.html')).replace('https://github.com/pietro00897/printhub/blob/main/docs/privacidade.md', 'privacidade.html'),
)

// 5) Manifesto do app instalável
const manifest = {
  id: './app/',
  name: 'PrintHub',
  short_name: 'PrintHub',
  description: 'Orçamento de impressão 3D, estoque de filamento e impressoras.',
  lang: 'pt-BR',
  start_url: './app/',
  scope: './',
  display: 'standalone',
  orientation: 'any',
  background_color: '#20262c',
  theme_color: '#20262c',
  categories: ['business', 'productivity', 'utilities'],
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}
writeFileSync(join(out, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2))

// 6) A página do app ganha o manifesto, o ícone do iPhone e o service worker
writeFileSync(join(out, 'register-sw.js'), "if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('../sw.js').catch(() => {}))\n")
const appIndex = join(out, 'app', 'index.html')
const pwaHead = [
  '<link rel="manifest" href="../manifest.webmanifest" />',
  '<link rel="apple-touch-icon" href="../icons/apple-touch-icon.png" />',
  '<meta name="apple-mobile-web-app-capable" content="yes" />',
  '<meta name="mobile-web-app-capable" content="yes" />',
  '<meta name="apple-mobile-web-app-title" content="PrintHub" />',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black" />',
  '<script src="../register-sw.js" defer></script>',
].join('\n    ')
writeFileSync(appIndex, read(appIndex).replace('</head>', `  ${pwaHead}\n  </head>`))
writeFileSync(join(out, '.nojekyll'), '')

// 7) Service worker com a lista de tudo que precisa para abrir sem internet
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}
const files = walk(out)
  .map((p) => relative(out, p).split(sep).join('/'))
  .filter((f) => f !== 'sw.js' && f !== '.nojekyll' && !f.endsWith('/index.html') && f !== 'index.html')
  .sort()
const hash = createHash('sha256')
for (const f of files) hash.update(f).update(readFileSync(join(out, f)))
hash.update(read(join(out, 'index.html'))).update(read(appIndex))
const version = hash.digest('hex').slice(0, 12)
const precache = ['./', 'app/', ...files]
writeFileSync(
  join(out, 'sw.js'),
  read(join(here, 'sw.template.js')).replace('__VERSION__', version).replace('__FILES__', JSON.stringify(precache, null, 2)),
)

console.log(`Site pronto em ${relative(process.cwd(), out) || '.'}: ${precache.length} arquivos guardados para uso offline (versão ${version}).`)
if (!pixKey) console.log('Sem VITE_PIX_KEY: a seção de apoio por Pix ficou de fora.')

// --- Markdown simples da política (títulos, parágrafos, listas, tabelas, negrito) ---
function inline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\b([\w.+-]+@[\w-]+\.[\w.]+)\b/g, '<a href="mailto:$1">$1</a>')
}

function markdownToHtml(md) {
  const lines = md.split(/\r?\n/)
  const html = []
  let para = []
  let list = null
  const flush = () => {
    if (para.length) html.push(`<p>${inline(para.join(' '))}</p>`)
    para = []
    if (list) html.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`)
    list = null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) {
      flush()
      continue
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line)
    if (h) {
      flush()
      html.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`)
      continue
    }
    if (line.startsWith('|')) {
      flush()
      const rows = []
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(lines[i++].trim())
      i--
      const cells = (r) => r.replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
      const [head, , ...body] = rows
      html.push(
        `<div class="table-wrap"><table><thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body
          .map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`,
      )
      continue
    }
    if (/^[-*]\s+/.test(line)) {
      if (para.length) {
        html.push(`<p>${inline(para.join(' '))}</p>`)
        para = []
      }
      ;(list ??= []).push(line.replace(/^[-*]\s+/, ''))
      continue
    }
    if (list) flush()
    para.push(line)
  }
  flush()
  return html.join('\n')
}

function privacyPage(md, fonts) {
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Política de privacidade · PrintHub</title>
    <meta name="theme-color" content="#20262C" />
    <link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png" />
    ${fonts}
    <link rel="stylesheet" href="landing.css" />
  </head>
  <body>
    <header class="top">
      <a class="brand" href="./" aria-label="PrintHub, início">
        <img src="icons/icon-192.png" alt="" width="30" height="30" />
        <span>PrintHub</span>
      </a>
      <a class="top-link" href="app/">Abrir o app</a>
    </header>
    <main class="doc">
${markdownToHtml(md)}
    </main>
    <footer class="foot">
      <span>PrintHub · grátis e de código aberto</span>
      <a href="./">Página inicial</a>
    </footer>
  </body>
</html>
`
}
