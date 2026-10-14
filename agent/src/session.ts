import { execFile } from 'node:child_process'
import { chmod, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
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
 * no Linux o arquivo é gravado com `chmod 600`.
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
    await fs.mkdir(dirname(path))
    await fs.writeFile(path, protectedMode ? await protector.protect(json) : json, 0o600)
  }

  return {
    async getItem(key) {
      return (await load())[key] ?? null
    },
    async setItem(key, value) {
      const data = await load()
      data[key] = value
      await save(data)
    },
    async removeItem(key) {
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
    },
  }
}
