// Verificação manual da descoberta de uma impressora Moonraker na rede local (só leitura).
// Varre a rede com GET /printer/info, imprime o host achado e a duração e consulta o status uma vez.
// Uso: node scripts/moonraker-discover-check.mjs <hostname>
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const [hostname] = process.argv.slice(2)
if (!hostname) {
  console.error('Uso: node scripts/moonraker-discover-check.mjs <hostname>')
  process.exit(2)
}

// os módulos são TypeScript: empacota num arquivo temporário e importa
const dir = await mkdtemp(join(tmpdir(), 'moonraker-discover-'))
const entry = join(dir, 'entry.ts')
const out = join(dir, 'entry.mjs')
try {
  const src = (f) => JSON.stringify(resolve(import.meta.dirname, '../src/printers', f).replaceAll('\\', '/'))
  await writeFile(entry, `export { discoverMoonraker } from ${src('discover')}\nexport { createMoonrakerDriver } from ${src('moonraker')}\n`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
  const { discoverMoonraker, createMoonrakerDriver } = await import(pathToFileURL(out).href)

  const t0 = Date.now()
  const found = await discoverMoonraker({ hostname })
  const ms = Date.now() - t0
  if (!found) {
    console.log(JSON.stringify({ hostname, found: null, ms }))
    process.exitCode = 1
  } else {
    console.log(JSON.stringify({ hostname, found: `http://${found.host}`, others: found.others.map((h) => `http://${h}`), ms }))
    try {
      console.log(JSON.stringify({ status: await createMoonrakerDriver({ host: found.host }).status() }, null, 2))
    } catch (e) {
      console.log(JSON.stringify({ statusError: e instanceof Error ? e.message : String(e) }))
      process.exitCode = 1
    }
  }
} finally {
  await rm(dir, { recursive: true, force: true })
}
