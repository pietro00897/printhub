// Monta dist/printhub-agent-windows/ e o zip. Uso: node scripts/package-win.mjs [--dry-run]
// --dry-run: não baixa o node.exe nem gera o zip (só valida a montagem da pasta).
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync } from 'fflate'

const NODE_VERSION = '22.14.0'
const NODE_ZIP = `node-v${NODE_VERSION}-win-x64.zip`
const NODE_BASE = `https://nodejs.org/dist/v${NODE_VERSION}`

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dryRun = process.argv.includes('--dry-run')
const outName = 'printhub-agent-windows'
const stage = join(root, 'dist', outName)
const zipPath = join(root, 'dist', `${outName}.zip`)

// %~dp0 faz o launcher funcionar de qualquer pasta; o agente lê agent.json do diretório atual.
const LAUNCHER = [
  '@echo off',
  'cd /d "%~dp0"',
  'if not exist agent.json (',
  '  copy agent.example.json agent.json >nul',
  '  echo Edite o agent.json e abra este atalho de novo.',
  '  notepad agent.json',
  '  exit /b 0',
  ')',
  '"%~dp0node.exe" "%~dp0agent.mjs" --detach',
  'if errorlevel 1 pause',
  '',
].join('\r\n')

function need(path) {
  if (!existsSync(path)) throw new Error(`Faltando ${path}. Rode "npm run build" antes.`)
}

async function downloadNodeExe() {
  const fetchBuf = async (url) => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`Falha ao baixar ${url}: ${r.status}`)
    return Buffer.from(await r.arrayBuffer())
  }
  const zip = await fetchBuf(`${NODE_BASE}/${NODE_ZIP}`)
  const sums = (await fetchBuf(`${NODE_BASE}/SHASUMS256.txt`)).toString('utf8')
  const expected = sums.split('\n').find((l) => l.endsWith(` ${NODE_ZIP}`))?.split(/\s+/)[0]
  const actual = createHash('sha256').update(zip).digest('hex')
  if (!expected || expected !== actual) throw new Error(`SHA256 do ${NODE_ZIP} não confere.`)
  const files = unzipSync(new Uint8Array(zip), { filter: (f) => f.name.endsWith('/node.exe') })
  const exe = Object.values(files)[0]
  if (!exe) throw new Error('node.exe não encontrado no zip do Node.')
  return exe
}

function walk(dir, base = dir, out = {}) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, base, out)
    else out[relative(base, p).split('\\').join('/')] = new Uint8Array(readFileSync(p))
  }
  return out
}

async function main() {
  need(join(root, 'dist', 'agent.mjs'))
  need(join(root, 'dist', 'detectorWorker.mjs'))
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })

  cpSync(join(root, 'dist', 'agent.mjs'), join(stage, 'agent.mjs'))
  // worker da IA: o agente o abre pelo caminho relativo ao próprio agent.mjs
  cpSync(join(root, 'dist', 'detectorWorker.mjs'), join(stage, 'detectorWorker.mjs'))
  cpSync(join(root, 'agent.example.json'), join(stage, 'agent.example.json'))
  cpSync(join(root, 'package.json'), join(stage, 'package.json'))
  cpSync(join(root, 'package-lock.json'), join(stage, 'package-lock.json'))
  writeFileSync(join(stage, 'PrintHub Agente.cmd'), LAUNCHER)

  // node_modules de produção (systray2 com os binários da bandeja, playwright-core...), com o lockfile.
  const npm = spawnSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], {
    cwd: stage,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    // só CPU: não baixa os binários CUDA opcionais do onnxruntime-node
    env: { ...process.env, ONNXRUNTIME_NODE_INSTALL: 'skip' },
  })
  if (npm.status !== 0) throw new Error('npm ci --omit=dev falhou.')
  const tray = join(stage, 'node_modules', 'systray2', 'traybin', 'tray_windows_release.exe')
  if (!existsSync(tray)) throw new Error('Binário da bandeja (systray2) não encontrado em node_modules.')
  // onnxruntime-node (IA): confere o binário win32-x64 e remove os de outros sistemas (economiza centenas de MB).
  const ortBin = join(stage, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6')
  if (!existsSync(join(ortBin, 'win32', 'x64', 'onnxruntime_binding.node'))) {
    throw new Error('Binário win32-x64 do onnxruntime-node não encontrado em node_modules.')
  }
  for (const os of ['darwin', 'linux']) rmSync(join(ortBin, os), { recursive: true, force: true })
  rmSync(join(ortBin, 'win32', 'arm64'), { recursive: true, force: true })
  // O instalador do Windows não precisa dos binários de outros sistemas.
  rmSync(join(stage, 'package-lock.json'))

  if (dryRun) {
    console.log(`[dry-run] pasta montada em ${stage} (sem node.exe e sem zip).`)
    for (const f of readdirSync(stage)) console.log(`  ${f}`)
    return
  }

  console.log(`Baixando Node ${NODE_VERSION} (win-x64)...`)
  writeFileSync(join(stage, 'node.exe'), await downloadNodeExe())

  // Entradas com pasta raiz "printhub-agent-windows/" dentro do zip.
  const files = walk(stage)
  const entries = Object.fromEntries(Object.entries(files).map(([k, v]) => [`${outName}/${k}`, v]))
  writeFileSync(zipPath, zipSync(entries, { level: 6 }))
  console.log(`Gerado ${zipPath}`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})
