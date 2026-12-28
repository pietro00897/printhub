import { createContext, useContext } from 'react'

/** `start` abre a configuração inicial de novo (botão em Config). Sem provedor, não há botão. */
export const OnboardingContext = createContext<{ start?: () => void }>({})

export const useOnboarding = () => useContext(OnboardingContext)
