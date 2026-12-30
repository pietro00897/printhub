import { useOnboarding } from '../app/onboarding/onboardingContext'
import { secondaryButtonCls } from '../ui/fields'

/** Botão para abrir de novo a configuração inicial (nome, impressora, filamento e energia). */
export function OnboardingRedoSection() {
  const { start } = useOnboarding()
  if (!start) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button type="button" className={secondaryButtonCls} onClick={start}>Refazer configuração inicial</button>
      <span className="text-[12.5px] text-zinc-500">Nome no orçamento, impressora, filamento e energia, em 4 passos.</span>
    </div>
  )
}
