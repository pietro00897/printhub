import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
// OUT_DIR existe para o teste do worker empacotado; o padrão é dist/.
const outdir = process.env.OUT_DIR || 'dist'

await build({
  // O worker da IA (decodificação do JPEG + onnxruntime) é um arquivo à parte, ao lado do agent.mjs:
  // detector.ts o abre com new Worker(new URL('./detectorWorker.mjs', import.meta.url)).
  entryPoints: { agent: 'src/main.ts', detectorWorker: 'src/ai/detectorWorker.ts' },
  outdir,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['systray2', 'playwright-core', 'sharp', 'onnxruntime-node'],
  // O leitor do app (../app/src/parser) importa fflate: resolve a partir do node_modules do agente.
  alias: { fflate: `${root}node_modules/fflate` },
  logLevel: 'info',
})
