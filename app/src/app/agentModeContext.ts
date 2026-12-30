import { createContext, useContext } from 'react'

/**
 * Modo simples: sem agente na conta, as telas escondem o que só funciona com ele (fatiados, fatiar,
 * notificações). Sem provedor (testes, telas soltas) vale `true`: tudo aparece, como antes.
 */
export const AgentModeContext = createContext<boolean>(true)

/** A conta tem (ou teve na última consulta) algum agente cadastrado. */
export const useHasAgent = () => useContext(AgentModeContext)
