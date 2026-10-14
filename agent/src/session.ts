import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Compatível com o `auth.storage` do supabase-js. */
export interface SessionStorage {
  getItem(key: string): Promise<string | null>
  setItem(key: string, value: string): Promise<void>
  removeItem(key: string): Promise<void>
}

export interface Protector {
  protect(text: string): Promise<string>
  unprotect(text: string): Promise<string>
}

export interface SessionFs {
  readFile(path: string): Promise<string>
  writeFile(path: string, data: string, mode: number): Promise<void>
  mkdir(path: string): Promise<void>
  unlink(path: string): Promise<void>
  rename(from: string, to: string): Promise<void>
}

const defaultFs: SessionFs = {
  readFile: (path) => readFile(path, 'utf8'),
  writeFile: async (path, data, mode) => {
    await writeFile(path, data, { mode })
    await chmod(path, mode)
  },
  mkdir: async (path) => {
    await mkdir(path, { recursive: true })
  },
  unlink: (path) => unlink(path),
  rename: (from, to) => rename(from, to),
}

function powershell(script: string, data: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { env: { ...process.env, PRINTHUB_DATA: data }, windowsHide: true },
      (err, stdout) => (err ? reject(err) : resolve(stdout.trim())),
    )
  })
}

/** Protetor padrão do Windows: DPAPI do usuário atual, via PowerShell. */
export function createDpapiProtector(run: (script: string, data: string) => Promise<string> = powershell): Protector {
  const prelude = 'Add-Type -AssemblyName System.Security;'
  return {
    protect: (text) =>
      run(
        `${prelude}$b=[Text.Encoding]::UTF8.GetBytes($env:PRINTHUB_DATA);` +
          `[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))`,
        text,
      ),
    unprotect: (text) =>
      run(
        `${prelude}$b=[Convert]::FromBase64String($env:PRINTHUB_DATA);` +
          `[Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))`,
        text,
      ),
  }
}

/**
 * Guarda a sessão num arquivo JSON. No Windows o conteúdo passa pelo `protector` (DPAPI);
 * no Linux o arquivo é gravado com `chmod 600`. As operações são serializadas e a gravação é atômica
 * (arquivo temporário + rename), então chamadas concorrentes nunca deixam um JSON corrompido.
 */
export function createSessionStorage(
  path: string,
  platform: string = process.platform,
  protector: Protector = createDpapiProtector(),
  fs: SessionFs = defaultFs,
): SessionStorage {
  const protectedMode = platform === 'win32'

  async function load(): Promise<Record<string, string>> {
    let text: string
    try {
      text = await fs.readFile(path)
    } catch {
      return {}
    }
    try {
      const plain = protectedMode ? await protector.unprotect(text) : text
      const data: unknown = JSON.parse(plain)
      return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, string>) : {}
    } catch {
      return {}
    }
  }

  async function save(data: Record<string, string>): Promise<void> {
    const json = JSON.stringify(data)
    const tmp = `${path}.tmp`
    await fs.mkdir(dirname(path))
    await fs.writeFile(tmp, protectedMode ? await protector.protect(json) : json, 0o600)
    await fs.rename(tmp, path)
  }

  // Fila de operações: cada uma começa quando a anterior terminou (com sucesso ou não).
  let queue: Promise<unknown> = Promise.resolve()
  function serial<T>(op: () => Promise<T>): Promise<T> {
    const run = queue.then(op, op)
    queue = run.catch(() => {})
    return run
  }

  return {
    getItem: (key) => serial(async () => (await load())[key] ?? null),
    setItem: (key, value) =>
      serial(async () => {
        const data = await load()
        data[key] = value
        await save(data)
      }),
    removeItem: (key) =>
      serial(async () => {
        const data = await load()
        delete data[key]
        if (Object.keys(data).length === 0) {
          try {
            await fs.unlink(path)
          } catch {
            // já não existia
          }
          return
        }
        await save(data)
      }),
  }
}
