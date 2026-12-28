import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { db as defaultDb, type PrintHubDB } from '../../db/db'
import { OnboardingWizard } from './OnboardingWizard'
import { OnboardingContext } from './onboardingContext'
import { markOnboardingDone, shouldOfferOnboarding } from './onboardingState'

/**
 * Abre a configuração inicial sozinha na conta nova (ver shouldOfferOnboarding) e sob pedido em Config.
 * Concluir ou pular grava `onboardingDoneAt` nas configurações, que sincronizam com a conta.
 */
export function OnboardingProvider({ db = defaultDb, children }: { db?: PrintHubDB; children: ReactNode }) {
  const navigate = useNavigate()
  const offer = useLiveQuery(() => shouldOfferOnboarding(db), [db]) ?? false
  const [manual, setManual] = useState(false)
  // Uma vez aberta sozinha, fica aberta até a pessoa fechar: o próprio passo da impressora já tira a
  // conta do estado "só exemplos" e não pode fechar a janela no meio.
  const [auto, setAuto] = useState(false)
  // Fechou nesta sessão: não reabre enquanto a gravação de "visto" chega ao banco.
  const [closed, setClosed] = useState(false)
  if (offer && !closed && !auto) setAuto(true)
  const open = manual || auto

  const close = useCallback(() => {
    setManual(false)
    setAuto(false)
    setClosed(true)
    void markOnboardingDone(db).catch((e) => console.error('Falha ao marcar a configuração inicial', e))
  }, [db])

  const start = useCallback(() => setManual(true), [])

  return (
    <OnboardingContext.Provider value={{ start }}>
      {children}
      {open && (
        <OnboardingWizard
          db={db}
          onSkip={close}
          onFinish={() => {
            close()
            navigate('/')
          }}
        />
      )}
    </OnboardingContext.Provider>
  )
}
