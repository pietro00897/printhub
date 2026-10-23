// Verificação manual do driver `flashforge-readonly` contra uma AD5X real (só leitura).
// Uso: node scripts/ad5x-readonly-check.mjs <host> <snapshot.jpg> [vezes=6] [intervaloS=10]
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const [host, snapshotPath, timesArg, intervalArg] = process.argv.slice(2)
if (!host || !snapshotPath) {
  console.error('Uso: node scripts/ad5x-readonly-check.mjs <host> <snapshot.jpg> [vezes=6] [intervaloS=10]')
  process.exit(2)
}
const times = Number(timesArg ?? 6)
const intervalS = Number(intervalArg ?? 10)

// o driver é TypeScript: empacota num arquivo temporário e importa
const dir = await mkdtemp(join(tmpdir(), 'ad5x-check-'))
const out = join(dir, 'driver.mjs')
await build({
  entryPoints: [resolve(import.meta.dirname, '../src/printers/flashforgeReadonly.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
  logLevel: 'error',
})
const { createFlashforgeReadonlyDriver } = await import(pathToFileURL(out).href)
const driver = createFlashforgeReadonlyDriver({ host })

for (let i = 0; i < times; i++) {
  if (i > 0) await new Promise((r) => setTimeout(r, intervalS * 1000))
  const t0 = Date.now()
  try {
    console.log(JSON.stringify({ at: new Date().toISOString(), ms: 0, ...(await driver.status()) }).replace('"ms":0', `"ms":${Date.now() - t0}`))
  } catch (e) {
    console.log(JSON.stringify({ at: new Date().toISOString(), ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) }))
  }
}

const jpeg = await driver.snapshot()
if (jpeg) {
  await writeFile(snapshotPath, jpeg)
  console.error(`Snapshot salvo em ${snapshotPath} (${jpeg.length} bytes)`)
} else {
  console.error('Snapshot: sem frame da câmera.')
}
