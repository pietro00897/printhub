/**
 * Leitura do log do Flash Studio (Orca-Flashforge). O formato NÃO é uma API: tudo aqui é melhor esforço,
 * tolerante a linhas quebradas e a campos que sumam numa atualização do fatiador.
 */

export interface IfsSlot {
  toolId: number
  slotId: number
  materialName: string
  color: string
}

export interface FlashStudioLogInfo {
  /** Nome do projeto aberto, sem pasta nem extensão (`set_project_filename`). */
  projectName?: string
  /** Nome que vai à impressora (`gcodeDstName`), com extensão. */
  gcodeDstName?: string
  slots: IfsSlot[]
}

const SLOT_RE =
  /toolId\s*[=:]\s*(\d+)\s*,\s*slotId\s*[=:]\s*(\d+)\s*,\s*materialName\s*[=:]\s*([^,\s]*)\s*,\s*slotMaterialColor\s*[=:]\s*(#[0-9A-Fa-f]{6,8})/g

/** Último nome de arquivo (sem pasta) de um caminho do Windows ou do Linux. */
function baseName(p: string): string {
  const parts = p.trim().split(/[\\/]/)
  return parts[parts.length - 1] ?? ''
}

/** Decodifica o log: UTF-8 estrito; se houver bytes inválidos, latin1 (nunca lança). */
export function decodeLog(buf: Buffer): string {
  // UTF-8 tolerante: byte inválido (ou caractere cortado no começo da cauda) vira U+FFFD só ali,
  // sem estragar os acentos do resto do texto.
  return new TextDecoder('utf-8', { fatal: false }).decode(buf)
}

export function stripExtension(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(0, i) : name
}

function lastMatch(text: string, re: RegExp): RegExpExecArray | null {
  let last: RegExpExecArray | null = null
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
  for (let m = g.exec(text); m; m = g.exec(text)) {
    last = m
    if (m[0] === '') g.lastIndex++
  }
  return last
}

/**
 * Extrai do texto do log (a cauda dele) o projeto, o nome de destino e o mapeamento do IFS do ÚLTIMO envio.
 * Com `pid`, ancora no `export_temp_file ... <pid>.3mf` e usa só o que veio antes dele.
 */
export function parseFlashStudioLog(text: string, pid?: string): FlashStudioLogInfo {
  const empty: FlashStudioLogInfo = { slots: [] }
  if (typeof text !== 'string' || text === '') return empty
  try {
    let scope = text
    if (pid) {
      const esc = pid.replace(/[^0-9A-Za-z_-]/g, '')
      const anchor = lastMatch(text, new RegExp(String.raw`export_temp_file[^\r\n]*[\\/]${esc}\.3mf`))
      if (anchor) scope = text.slice(0, anchor.index + anchor[0].length)
    }
    const info: FlashStudioLogInfo = { slots: [] }

    const sendIdx = scope.lastIndexOf('onSendClicked')
    const sendScope = sendIdx >= 0 ? scope.slice(sendIdx) : ''

    const proj = lastMatch(scope, /set_project_filename\s*[:=]\s*([^\r\n]+)/)
    if (proj) {
      const name = stripExtension(baseName(proj[1]))
      // "empty" = projeto fechado/resetado: sem projeto
      if (name && name.toLowerCase() !== 'empty') info.projectName = name
    }

    const dst = lastMatch(sendScope || scope, /gcodeDstName\s*[:=]\s*(.+?\.(?:3mf|gcode|gx)|[^\r\n,]+)/i)
    if (dst) {
      const name = baseName(dst[1]).replace(/["'\s]+$/, '').replace(/^["'\s]+/, '')
      if (name) info.gcodeDstName = name
    }

    if (sendScope) {
      // só o primeiro bloco de slots depois do clique (o mesmo envio), sem repetir o mesmo toolId
      const seen = new Set<number>()
      for (const m of sendScope.matchAll(SLOT_RE)) {
        const toolId = Number(m[1])
        if (seen.has(toolId)) continue
        seen.add(toolId)
        info.slots.push({ toolId, slotId: Number(m[2]), materialName: m[3], color: m[4] })
      }
    }
    return info
  } catch {
    return empty
  }
}
