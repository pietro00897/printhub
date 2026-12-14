// Rascunhos de formulário: o que foi digitado e ainda não foi salvo sobrevive à troca de aba
// (a tela desmonta) e, com a decisão de produto UX1, ao fechar e reabrir o app.
//
// Dois níveis: a memória (instantânea, vale enquanto o app está aberto) e o armazenamento do aparelho
// (grava com atraso e ao sair da tela). Ler da memória = troca de aba, volta em silêncio; ler só do
// armazenamento = veio de uma sessão anterior, a tela mostra "Rascunho recuperado".
// Nunca passe aqui senha, token ou segredo: quem chama escolhe só campos seguros.

/** Reabrir o app traz o rascunho de volta? Troque para 'session' para valer só com o app aberto. */
export const DRAFT_PERSISTENCE: 'local' | 'session' = 'local'
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const PREFIX = 'printhub:draft:'
const WRITE_DELAY_MS = 400

interface Entry {
  json: string
  version?: string
  savedAt: number
}

const memory = new Map<string, Entry>()
const pending = new Map<string, ReturnType<typeof setTimeout>>()

function storage(): Storage | null {
  try {
    return DRAFT_PERSISTENCE === 'local' ? localStorage : sessionStorage
  } catch {
    return null
  }
}

function writeStorage(key: string) {
  const entry = memory.get(key)
  if (!entry) return
  try {
    storage()?.setItem(PREFIX + key, JSON.stringify(entry))
  } catch {
    // Sem espaço: nunca deixa a versão antiga no lugar (voltaria desatualizada); o rascunho segue só na memória.
    try {
      storage()?.removeItem(PREFIX + key)
    } catch {
      // idem
    }
  }
}

/** Rascunho da chave. `recovered` = veio do armazenamento (sessão anterior), não da memória. */
export function getDraft(key: string, version?: string): { json: string; recovered: boolean } | null {
  let entry = memory.get(key)
  let recovered = false
  if (!entry) {
    try {
      const raw = storage()?.getItem(PREFIX + key)
      if (raw) {
        const e = JSON.parse(raw) as Partial<Entry>
        if (e && typeof e.json === 'string' && typeof e.savedAt === 'number') entry = { json: e.json, version: e.version, savedAt: e.savedAt }
      }
    } catch {
      entry = undefined
    }
    if (entry) {
      recovered = true
      if (Date.now() - entry.savedAt > DRAFT_TTL_MS) {
        removeDraft(key)
        return null
      }
      memory.set(key, entry)
    }
  }
  if (!entry) return null
  if (version !== undefined && entry.version !== undefined && entry.version !== version) {
    removeDraft(key)
    return null
  }
  return { json: entry.json, recovered }
}

export function setDraft(key: string, json: string, version?: string) {
  memory.set(key, { json, version, savedAt: Date.now() })
  const old = pending.get(key)
  if (old) clearTimeout(old)
  pending.set(
    key,
    setTimeout(() => {
      pending.delete(key)
      writeStorage(key)
    }, WRITE_DELAY_MS),
  )
}

/** Grava já o que está pendente (ao desmontar a tela ou fechar a janela). */
export function flushDraft(key: string) {
  const t = pending.get(key)
  if (!t) return
  clearTimeout(t)
  pending.delete(key)
  writeStorage(key)
}

export function flushAllDrafts() {
  for (const key of [...pending.keys()]) flushDraft(key)
}

/** Salvou ou descartou: apaga tudo, inclusive a gravação que ainda estava para acontecer. */
export function removeDraft(key: string) {
  const t = pending.get(key)
  if (t) clearTimeout(t)
  pending.delete(key)
  memory.delete(key)
  try {
    storage()?.removeItem(PREFIX + key)
  } catch {
    // idem
  }
}

const OWNER_KEY = 'printhub:draft-owner'

/** Apaga todos os rascunhos (logout): o próximo a entrar neste aparelho não vê o que o anterior digitou. */
export function clearAllDrafts() {
  for (const t of pending.values()) clearTimeout(t)
  pending.clear()
  memory.clear()
  try {
    const st = storage()
    if (!st) return
    for (const k of Object.keys(st)) if (k.startsWith(PREFIX)) st.removeItem(k)
  } catch {
    // idem
  }
}

/** Chame ao entrar: se quem está logado não é o dono dos rascunhos guardados, apaga-os. */
export function claimDrafts(userId: string) {
  try {
    const st = storage()
    if (!st) return
    const owner = st.getItem(OWNER_KEY)
    if (owner === userId) return
    if (owner !== null || st.length > 0) clearAllDrafts()
    st.setItem(OWNER_KEY, userId)
  } catch {
    // idem
  }
}

/** Só para testes: zera a memória (como fechar o app). */
export function resetDraftsForTest(opts: { keepStorage?: boolean } = {}) {
  for (const t of pending.values()) clearTimeout(t)
  pending.clear()
  memory.clear()
  if (!opts.keepStorage) {
    try {
      localStorage.clear()
      sessionStorage.clear()
    } catch {
      // idem
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushAllDrafts)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAllDrafts()
  })
}
