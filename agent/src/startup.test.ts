import { describe, expect, it } from 'vitest'
import { createStartup, startupCmdContent, startupDir, type StartupFs } from './startup'

function fakeFs() {
  const files = new Map<string, string>()
  const dirs: string[] = []
  const fs: StartupFs = {
    exists: async (p) => files.has(p),
    writeFile: async (p, d) => void files.set(p, d),
    mkdir: async (p) => void dirs.push(p),
    remove: async (p) => void files.delete(p),
  }
  return { fs, files, dirs }
}

const deps = { appData: 'C:\\Users\\a\\AppData\\Roaming', nodeExe: 'C:\\PH\\node.exe', agentScript: 'C:\\PH\\agent.mjs' }

describe('startup', () => {
  it('aponta para a pasta Startup', () => {
    expect(startupDir(deps.appData)).toBe(
      'C:\\Users\\a\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs\\Startup',
    )
  })

  it('o .cmd entra na pasta do agente e inicia sem janela (--detach)', () => {
    const c = startupCmdContent(deps.nodeExe, deps.agentScript)
    expect(c).toContain('cd /d "C:\\PH"')
    expect(c).toContain('"C:\\PH\\node.exe" "C:\\PH\\agent.mjs" --detach')
    expect(c).not.toMatch(/start .*\/min/)
    expect(c).not.toContain('pause')
    expect(c).toContain('\r\n')
  })

  it('liga, desliga e alterna', async () => {
    const t = fakeFs()
    const s = createStartup({ ...deps, fs: t.fs })
    expect(await s.isEnabled()).toBe(false)
    expect(await s.toggle()).toBe(true)
    expect(await s.isEnabled()).toBe(true)
    expect([...t.files.keys()][0]).toMatch(/Startup\\PrintHub Agente\.cmd$/)
    expect(t.dirs).toHaveLength(1)
    expect(await s.toggle()).toBe(false)
    expect(t.files.size).toBe(0)
  })
})
