import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))

await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/agent.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['systray2', 'playwright-core', 'sharp', 'onnxruntime-node'],
  // O leitor do app (../app/src/parser) importa fflate: resolve a partir do node_modules do agente.
  alias: { fflate: `${root}node_modules/fflate` },
  logLevel: 'info',
})
