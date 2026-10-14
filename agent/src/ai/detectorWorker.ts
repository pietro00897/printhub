// Entrada do worker (empacotada à parte em dist/detectorWorker.mjs): ver detector.ts e workerProtocol.ts.
import { parentPort } from 'node:worker_threads'
import { attachWorker } from './workerProtocol'

if (parentPort) attachWorker(parentPort)
