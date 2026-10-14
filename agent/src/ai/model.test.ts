import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { downloadModel, type ModelFs } from './model'

function fakeFs() {
  const files = new Map<string, Buffer>()
  const fs: ModelFs = {
    mkdir: async () => {},
    createSink(path) {
      files.set(path, Buffer.alloc(0))
      return {
        write: async (c) => void files.set(path, Buffer.concat([files.get(path)!, c])),
        close: async () => {},
      }
    },
    rename: async (a, b) => {
      files.set(b, files.get(a)!)
      files.delete(a)
    },
    rm: async (p) => void files.delete(p),
  }
  return { fs, files }
}

function fakeFetch(chunks: Uint8Array[], status = 200): typeof fetch {
  return (async () =>
    new Response(
      new ReadableStream({
        start(c) {
          for (const ch of chunks) c.enqueue(ch)
          c.close()
        },
      }),
      { status },
    )) as typeof fetch
}

const data = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])]
const sha = createHash('sha256').update(Buffer.from([1, 2, 3, 4, 5])).digest('hex')

describe('downloadModel', () => {
  it('grava em .tmp, confere o hash e renomeia', async () => {
    const { fs, files } = fakeFs()
    await downloadModel({ url: 'u', sha256: sha, dest: '/m/failure.onnx', fetch: fakeFetch(data), fs })
    expect([...files.keys()]).toEqual(['/m/failure.onnx'])
    expect([...files.get('/m/failure.onnx')!]).toEqual([1, 2, 3, 4, 5])
  })

  it('hash diferente apaga o arquivo e lança', async () => {
    const { fs, files } = fakeFs()
    await expect(
      downloadModel({ url: 'u', sha256: 'f'.repeat(64), dest: '/m/failure.onnx', fetch: fakeFetch(data), fs }),
    ).rejects.toThrow('Hash do modelo não confere')
    expect(files.size).toBe(0)
  })

  it('erro HTTP não cria arquivo', async () => {
    const { fs, files } = fakeFs()
    await expect(
      downloadModel({ url: 'u', sha256: sha, dest: '/m/x', fetch: fakeFetch([], 404), fs }),
    ).rejects.toThrow('HTTP 404')
    expect(files.size).toBe(0)
  })
})
