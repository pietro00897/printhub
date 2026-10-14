import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

export interface ModelSink {
  write(chunk: Uint8Array): Promise<void>
  close(): Promise<void>
}

export interface ModelFs {
  mkdir(dir: string): Promise<void>
  createSink(path: string): ModelSink
  rename(from: string, to: string): Promise<void>
  rm(path: string): Promise<void>
}

export const nodeModelFs: ModelFs = {
  mkdir: async (dir) => void (await mkdir(dir, { recursive: true })),
  createSink(path) {
    const stream = createWriteStream(path)
    let failure: Error | null = null
    stream.on('error', (e) => {
      failure = e
    })
    return {
      write: (chunk) =>
        new Promise((resolve, reject) => {
          if (failure) return reject(failure)
          stream.write(chunk, (e) => (e ? reject(e) : resolve()))
        }),
      close: () =>
        new Promise((resolve, reject) => {
          if (failure) return reject(failure)
          stream.end((e?: Error | null) => (e ? reject(e) : resolve()))
        }),
    }
  },
  rename,
  rm: (path) => rm(path, { force: true }),
}

export interface DownloadModelOptions {
  url: string
  sha256: string
  dest: string
  fetch?: typeof fetch
  fs?: ModelFs
}

/** Baixa o modelo (streaming) para `<dest>.tmp`, confere o SHA-256 e só então renomeia para `dest`. */
export async function downloadModel(opts: DownloadModelOptions): Promise<void> {
  const doFetch = opts.fetch ?? fetch
  const fs = opts.fs ?? nodeModelFs
  const tmp = `${opts.dest}.tmp`

  const res = await doFetch(opts.url)
  if (!res.ok || !res.body) throw new Error(`Falha ao baixar o modelo: HTTP ${res.status}`)

  await fs.mkdir(dirname(opts.dest))
  const hash = createHash('sha256')
  const sink = fs.createSink(tmp)
  try {
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      hash.update(value)
      await sink.write(value)
    }
    await sink.close()
  } catch (e) {
    await sink.close().catch(() => {})
    await fs.rm(tmp)
    throw e
  }

  if (hash.digest('hex') !== opts.sha256.toLowerCase()) {
    await fs.rm(tmp)
    throw new Error('Hash do modelo não confere')
  }
  await fs.rename(tmp, opts.dest)
}
