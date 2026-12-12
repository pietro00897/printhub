import type { Agent } from '../domain/types'
import type { Tone } from '../ui/tones'

/** Estado do bloco "Pastas dos fatiados" derivado da linha do agente. Módulo puro. */

export function relTime(iso: string | null | undefined, now: number): string {
  if (!iso) return 'nunca'
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return `há ${s} s`
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`
  return `há ${Math.floor(s / 86400)} d`
}

/** O bloco aparece para quem procura fatiados (Windows, capacidade) ou já publicou as pastas. */
export function watchesSliced(agent: Agent): boolean {
  return (
    agent.platform === 'win32' ||
    agent.capabilities.includes('sliced-files') ||
    !!agent.watchFoldersAppliedAt ||
    (agent.watchFoldersActive?.length ?? 0) > 0
  )
}

export type FoldersState = 'applied' | 'default' | 'pending' | 'noinfo'

export interface FoldersStatus {
  state: FoldersState
  chip: string
  tone: Tone
  text: string
  /** Aviso extra (noticeCls) para o agente sem a versão nova. */
  notice: string | null
}

export function foldersStatus(agent: Agent, online: boolean, now: number): FoldersStatus {
  const applied = agent.watchFoldersAppliedAt ?? null
  const updated = agent.watchFoldersUpdatedAt ?? null
  const active = agent.watchFoldersActive ?? []

  if (!applied && active.length === 0) {
    return {
      state: 'noinfo',
      chip: 'Sem informação',
      tone: 'neutral',
      text: '',
      notice:
        'Este agente ainda não informa as pastas. Atualize o agente no notebook para ver e mudar as pastas daqui.' +
        (updated ? ' O que você salvar vale depois da atualização.' : ''),
    }
  }
  const pending = !!updated && (!applied || Date.parse(updated) > Date.parse(applied))
  if (pending) {
    const seen = agent.lastSeen ? `visto ${relTime(agent.lastSeen, now)}` : 'nunca visto'
    return {
      state: 'pending',
      chip: 'Aguardando o agente',
      tone: 'warn',
      text: online ? 'Salvo. O agente aplica em até 1 minuto.' : `Salvo. O agente aplica quando o notebook ligar (${seen}).`,
      notice: null,
    }
  }
  if (agent.watchFolders == null) {
    return { state: 'default', chip: 'Padrão', tone: 'neutral', text: `O agente usa as pastas padrão. Aplicado ${relTime(applied, now)}.`, notice: null }
  }
  return { state: 'applied', chip: 'Aplicado', tone: 'ok', text: `O agente aplicou estas pastas ${relTime(applied, now)}.`, notice: null }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function problemCounts(agent: Agent): { missing: number; error: number } {
  const active = agent.watchFoldersActive ?? []
  return { missing: active.filter((f) => f.status === 'missing').length, error: active.filter((f) => f.status === 'error').length }
}

/** "3 pastas · 1 recusada · 2 não encontradas". */
export function summaryText(agent: Agent): string {
  const n = agent.watchFoldersActive?.length ?? 0
  const { missing, error } = problemCounts(agent)
  const parts = [n === 0 ? 'nenhuma pasta' : plural(n, 'pasta', 'pastas')]
  if (error) parts.push(plural(error, 'recusada', 'recusadas'))
  if (missing) parts.push(plural(missing, 'não encontrada', 'não encontradas'))
  return parts.join(' · ')
}
