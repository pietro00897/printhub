import { describe, expect, it } from 'vitest'
import { createDpapiProtector, createSessionStorage, type Protector, type SessionFs } from './session'

function memFs() {
  const files = new Map<string, { data: string; mode: number }>()
  const fs: SessionFs = {
    readFile: async (p) => {
      const f = files.get(p)
      if (!f) throw new Error('ENOENT')
      return f.data
    },
    writeFile: async (p, data, mode) => {
      files.set(p, { data, mode })
    },
    mkdir: async () => {},
    unlink: async (p) => {
      files.delete(p)
    },
    rename: async (from, to) => {
      const f = files.get(from)
      if (!f) throw new Error('ENOENT')
      files.set(to, f)
      files.delete(from)
    },
  }
  return { files, fs }
}

const fakeProtector: Protector = {
  protect: async (t) => `ENC:${Buffer.from(t).toString('base64')}`,
  unprotect: async (t) => Buffer.from(t.slice(4), 'base64').toString(),
}

describe('createSessionStorage', () => {
  it('no Linux grava JSON puro com modo 600', async () => {
    const { files, fs } = memFs()
    const s = createSessionStorage('/x/session.json', 'linux', fakeProtector, fs)
    await s.setItem('k', 'v')
    expect(files.get('/x/session.json')).toEqual({ data: '{"k":"v"}', mode: 0o600 })
    expect(files.has('/x/session.json.tmp')).toBe(false)
    expect(await s.getItem('k')).toBe('v')
    expect(await s.getItem('outra')).toBeNull()
  })

  it('setItem concorrentes terminam com JSON válido contendo todas as chaves, via arquivo temporário', async () => {
    const files = new Map<string, string>()
    const written: string[] = []
    const delay = () => new Promise((r) => setTimeout(r, Math.random() * 3))
    const fs: SessionFs = {
      readFile: async (p) => {
        await delay()
        const f = files.get(p)
        if (f === undefined) throw new Error('ENOENT')
        return f
      },
      writeFile: async (p, data) => {
        await delay()
        written.push(p)
        files.set(p, data)
      },
      mkdir: async () => {},
      unlink: async (p) => void files.delete(p),
      rename: async (from, to) => {
        await delay()
        files.set(to, files.get(from) ?? '')
        files.delete(from)
      },
    }
    const s = createSessionStorage('/s.json', 'linux', fakeProtector, fs)
    await Promise.all(Array.from({ length: 20 }, (_, i) => s.setItem(`k${i}`, `v${i}`)))
    const parsed = JSON.parse(files.get('/s.json') ?? '') as Record<string, string>
    expect(Object.keys(parsed)).toHaveLength(20)
    expect(parsed.k13).toBe('v13')
    expect(written.every((p) => p === '/s.json.tmp')).toBe(true)
    expect(files.has('/s.json.tmp')).toBe(false)
  })

  it('uma falha não trava as próximas operações', async () => {
    const { files, fs } = memFs()
    let fail = true
    const flaky: SessionFs = { ...fs, writeFile: async (p, d, m) => (fail ? ((fail = false), Promise.reject(new Error('disco'))) : fs.writeFile(p, d, m)) }
    const s = createSessionStorage('/s.json', 'linux', fakeProtector, flaky)
    await expect(s.setItem('a', '1')).rejects.toThrow('disco')
    await s.setItem('b', '2')
    expect(JSON.parse(files.get('/s.json')?.data ?? '')).toEqual({ b: '2' })
  })

  it('no Windows protege o conteúdo e lê de volta', async () => {
    const { files, fs } = memFs()
    const s = createSessionStorage('C:\\a\\session.json', 'win32', fakeProtector, fs)
    await s.setItem('k', 'v')
    const raw = files.get('C:\\a\\session.json')?.data ?? ''
    expect(raw.startsWith('ENC:')).toBe(true)
    expect(raw).not.toContain('"k"')
    expect(await s.getItem('k')).toBe('v')
  })

  it('removeItem apaga a chave e o arquivo quando fica vazio', async () => {
    const { files, fs } = memFs()
    const s = createSessionStorage('/s.json', 'linux', fakeProtector, fs)
    await s.setItem('a', '1')
    await s.setItem('b', '2')
    await s.removeItem('a')
    expect(await s.getItem('a')).toBeNull()
    expect(await s.getItem('b')).toBe('2')
    await s.removeItem('b')
    expect(files.has('/s.json')).toBe(false)
  })

  it('arquivo corrompido vira sessão vazia', async () => {
    const { files, fs } = memFs()
    files.set('/s.json', { data: 'lixo', mode: 0o600 })
    const s = createSessionStorage('/s.json', 'linux', fakeProtector, fs)
    expect(await s.getItem('k')).toBeNull()
  })
})

describe('createDpapiProtector', () => {
  it('chama o PowerShell com ProtectedData CurrentUser e passa o dado pelo ambiente', async () => {
    const seen: Array<{ script: string; data: string }> = []
    const p = createDpapiProtector(async (script, data) => {
      seen.push({ script, data })
      return 'out'
    })
    expect(await p.protect('segredo')).toBe('out')
    expect(await p.unprotect('b64')).toBe('out')
    expect(seen[0].script).toContain("ProtectedData]::Protect")
    expect(seen[0].script).toContain("'CurrentUser'")
    expect(seen[0].data).toBe('segredo')
    expect(seen[1].script).toContain('Unprotect')
  })
})
