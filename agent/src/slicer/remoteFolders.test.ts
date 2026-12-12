import { describe, expect, it } from 'vitest'
import { MAX_SLICED_BYTES } from './watch'
import { describeLocalFolders, resolveRemoteFolders, type ResolveEnv } from './remoteFolders'

const e: ResolveEnv = {
  platform: 'win32',
  home: 'C:\\Users\\p',
  env: {
    TEMP: 'C:\\Users\\p\\AppData\\Local\\Temp',
    APPDATA: 'C:\\Users\\p\\AppData\\Roaming',
    EVIL_UNC: '\\\\srv\\share',
    EVIL_DOTS: 'C:\\a\\..\\b',
    EVIL_REL: 'pasta',
  },
}

function one(entry: unknown, env: ResolveEnv = e) {
  const out = resolveRemoteFolders([entry], env)
  if (!out.ok) throw new Error(out.reason)
  return out.value
}

describe('resolveRemoteFolders', () => {
  it('aceita pasta absoluta local, %VAR% e ~, e guarda o caminho sem expandir', () => {
    const v = resolveRemoteFolders(
      [
        { path: 'D:\\Fatiados', source: 'folder' },
        { path: '%TEMP%\\x', source: 'folder' },
        { path: '~\\Documentos', source: 'folder' },
      ],
      e,
    )
    if (!v.ok) throw new Error(v.reason)
    expect(v.value.folders.map((f) => f.path)).toEqual(['D:\\Fatiados', '%TEMP%\\x', '~\\Documentos'])
    expect(v.value.active.map((a) => [a.status, a.resolvedPath])).toEqual([
      ['ok', 'D:\\Fatiados'],
      ['ok', 'C:\\Users\\p\\AppData\\Local\\Temp\\x'],
      ['ok', 'C:\\Users\\p\\Documentos'],
    ])
  })

  it('extensões são fixas por fonte e o campo extensions da nuvem é ignorado', () => {
    const v = resolveRemoteFolders(
      [
        { path: 'D:\\a', source: 'flash-studio', extensions: ['.exe', '.bat'] },
        { path: 'D:\\b', source: 'orcaslicer', extensions: ['.3mf', '.exe'] },
        { path: 'D:\\c', source: 'folder', extensions: ['.dll'] },
      ],
      e,
    )
    if (!v.ok) throw new Error(v.reason)
    expect(v.value.folders.map((f) => f.extensions)).toEqual([['.3mf'], ['.gcode'], ['.3mf', '.gcode', '.gx']])
    expect(v.value.active.map((a) => a.extensions)).toEqual([['.3mf'], ['.gcode'], ['.3mf', '.gcode', '.gx']])
  })

  it.each([
    ['relativo simples', 'pasta\\sub'],
    ['relativo com ponto', '.\\sub'],
    ['sem letra de unidade', '\\Windows\\Temp'],
    ['letra de unidade sem barra', 'C:pasta'],
    ['UNC com barras invertidas', '\\\\servidor\\compartilhada'],
    ['UNC com barras normais', '//servidor/compartilhada'],
    ['UNC misto', '\\/servidor/x'],
    ['.. no meio', 'C:\\a\\..\\b'],
    ['.. no fim', 'C:\\a\\..'],
    ['.. depois de %VAR%', '%TEMP%\\..\\..\\Windows'],
    ['.. com barras normais', 'C:/a/../b'],
    ['caractere de controle', 'C:\\a\\b\u0007c'],
    ['quebra de linha', 'C:\\a\n\\b'],
    ['nulo embutido', 'C:\\a\u0000b'],
    ['vazio', '   '],
    ['maior que 500 caracteres', 'C:\\' + 'a'.repeat(500)],
  ])('recusa %s e mostra o motivo em active (status error)', (_n, path) => {
    const v = one({ path, source: 'folder' })
    expect(v.folders).toEqual([])
    expect(v.active).toHaveLength(1)
    expect(v.active[0]).toMatchObject({ status: 'error', resolvedPath: null })
    expect(v.active[0].message).toBeTruthy()
    expect(v.messages[0]).toContain('recusada')
  })

  it('recusa de novo depois de expandir: %VAR% que vira UNC, com .. ou relativo, e variável inexistente', () => {
    const unc = one({ path: '%EVIL_UNC%\\x', source: 'folder' })
    expect(unc.folders).toEqual([])
    expect(unc.active[0].message).toMatch(/depois de expandir/)
    const dots = one({ path: '%EVIL_DOTS%\\x', source: 'folder' })
    expect(dots.folders).toEqual([])
    expect(dots.active[0].message).toMatch(/depois de expandir/)
    const rel = one({ path: '%EVIL_REL%\\x', source: 'folder' })
    expect(rel.folders).toEqual([])
    expect(rel.active[0].message).toMatch(/absoluto/)
    const none = one({ path: '%NAO_EXISTE%\\x', source: 'folder' })
    expect(none.folders).toEqual([])
    expect(none.active[0].message).toMatch(/variável/)
  })

  it('"~" sem pasta do usuário é recusado', () => {
    expect(one({ path: '~\\x', source: 'folder' }, { ...e, home: '' }).folders).toEqual([])
  })

  it('fonte desconhecida ou ausente é recusada; uma pasta ruim não derruba as boas', () => {
    const v = resolveRemoteFolders(
      [
        { path: 'D:\\a', source: 'cura' },
        { path: 'D:\\b' },
        'texto solto',
        null,
        { path: 'D:\\ok', source: 'folder' },
      ],
      e,
    )
    if (!v.ok) throw new Error(v.reason)
    expect(v.value.folders.map((f) => f.path)).toEqual(['D:\\ok'])
    expect(v.value.active.map((a) => a.status)).toEqual(['error', 'error', 'error', 'error', 'ok'])
    expect(v.value.messages).toHaveLength(4)
  })

  it('recursivo só no caminho padrão do fatiador ou com recursive: true explícito', () => {
    const v = resolveRemoteFolders(
      [
        { path: '%TEMP%\\orcaslicer_model', source: 'orcaslicer' },
        { path: 'D:\\outra', source: 'orcaslicer' },
        { path: 'D:\\outra2', source: 'folder', recursive: true },
        { path: 'D:\\outra3', source: 'folder', recursive: 'sim' },
        { path: 'c:/users/p/appdata/local/temp/ORCASLICER_MODEL/', source: 'orcaslicer' },
      ],
      e,
    )
    if (!v.ok) throw new Error(v.reason)
    // o 5º é igual ao 1º depois de expandir e normalizar caixa/barras: duplicado removido
    expect(v.value.folders.map((f) => f.recursive)).toEqual([true, false, true, false])
    expect(v.value.folders).toHaveLength(4)
  })

  it('pasta padrão com recursive:false explícito não vira recursiva; padrão só vale na fonte certa', () => {
    expect(one({ path: '%TEMP%\\orcaslicer_model', source: 'orcaslicer', recursive: false }).folders[0].recursive).toBe(false)
    expect(one({ path: '%TEMP%\\orcaslicer_model', source: 'folder' }).folders[0].recursive).toBe(false)
  })

  it('logDir do flash-studio é o padrão do agente; a nuvem não escolhe', () => {
    const f = one({ path: 'D:\\slice', source: 'flash-studio', logDir: 'C:\\Windows\\System32' }).folders[0]
    expect(f.logDir).toBe('%APPDATA%\\Orca-Flashforge\\log')
    expect(one({ path: 'D:\\x', source: 'folder', logDir: 'C:\\x' }).folders[0].logDir).toBeNull()
  })

  it('máximo de 20 pastas: 21 recusa a lista inteira; 20 passam', () => {
    const mk = (n: number) => Array.from({ length: n }, (_v, i) => ({ path: `D:\\p${i}`, source: 'folder' }))
    const bad = resolveRemoteFolders(mk(21), e)
    expect(bad.ok).toBe(false)
    expect(bad.ok === false && bad.reason).toMatch(/máximo/)
    const good = resolveRemoteFolders(mk(20), e)
    expect(good.ok && good.value.folders.length).toBe(20)
  })

  it('o que não é lista é recusado por inteiro', () => {
    expect(resolveRemoteFolders({ path: 'D:\\x' }, e).ok).toBe(false)
    expect(resolveRemoteFolders('x', e).ok).toBe(false)
  })

  it('duplicados (caixa e barras diferentes) são removidos', () => {
    const v = resolveRemoteFolders(
      [
        { path: 'D:\\Fatiados\\', source: 'folder' },
        { path: 'd:/fatiados', source: 'folder' },
        { path: 'D:\\Fatiados\\\\', source: 'orcaslicer' },
      ],
      e,
    )
    if (!v.ok) throw new Error(v.reason)
    expect(v.value.folders).toHaveLength(1)
    expect(v.value.active).toHaveLength(1)
    expect(v.value.messages.some((m) => m.includes('repetida'))).toBe(true)
  })

  it('fora do Windows aceita só absoluto POSIX (e ~), não relativo nem //rede', () => {
    const linux: ResolveEnv = { platform: 'linux', home: '/home/pi', env: {} }
    const v = resolveRemoteFolders(
      [
        { path: '/srv/gcodes', source: 'folder' },
        { path: '~/gcodes', source: 'folder' },
        { path: '//srv/x', source: 'folder' },
        { path: 'gcodes', source: 'folder' },
      ],
      linux,
    )
    if (!v.ok) throw new Error(v.reason)
    expect(v.value.folders.map((f) => f.path)).toEqual(['/srv/gcodes', '~/gcodes'])
    expect(v.value.active[1].resolvedPath).toBe('/home/pi/gcodes')
  })

  it('o limite de tamanho do FT4 não vem da config remota (continua 50 MB no watcher)', () => {
    const v = one({ path: 'D:\\x', source: 'folder', maxBytes: 999999999999, maxSize: 1e12 })
    expect(Object.keys(v.folders[0]).sort()).toEqual(['extensions', 'logDir', 'path', 'recursive', 'source'])
    expect(MAX_SLICED_BYTES).toBe(52428800)
  })
})

describe('describeLocalFolders', () => {
  it('descreve a config local e marca variável inexistente como erro', () => {
    const a = describeLocalFolders(
      [
        { path: '%TEMP%\\x', source: 'folder', recursive: false, extensions: ['.3mf'], logDir: null },
        { path: '%NADA%\\x', source: 'folder', recursive: false, extensions: ['.3mf'], logDir: null },
      ],
      e,
    )
    expect(a.map((x) => x.status)).toEqual(['ok', 'error'])
  })
})
