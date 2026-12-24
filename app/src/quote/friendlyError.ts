/** Erros de rede e do Storage chegam em inglês ("Failed to fetch"): troca por uma frase em português. */
export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : ''
  const name = e instanceof Error ? e.name : ''
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return 'Sem conexão com o servidor. Confira a internet e tente de novo.'
  if (name.startsWith('Storage')) return 'Não foi possível enviar o PDF agora. Tente de novo em instantes.'
  return msg || 'Algo deu errado.'
}
