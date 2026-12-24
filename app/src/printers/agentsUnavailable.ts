import type { Agent } from '../domain/types'

export const OFFLINE_AGENTS_MSG = 'Sem internet: o estado aparece quando a conexão voltar.'
export const LOADING_AGENTS_MSG = 'Carregando agentes…'

/**
 * Quando a lista de agentes não é confiável (sem internet, carregando ou falhou), devolve a frase
 * para mostrar no lugar de "Sem agente configurado". `null` = a lista é confiável.
 */
export function agentsUnavailable(a: { agents: Agent[]; loading: boolean; error: string | null; online: boolean }): string | null {
  if (!a.online) return OFFLINE_AGENTS_MSG
  if (a.error && a.agents.length === 0) return a.error
  if (a.loading && a.agents.length === 0) return LOADING_AGENTS_MSG
  return null
}
