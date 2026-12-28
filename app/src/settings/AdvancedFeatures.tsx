import type { ReactNode } from 'react'
import { h2Cls } from '../ui/layout'

/**
 * Agentes e notificações só servem com o agente instalado. Sem agente na conta, a Config os mostra
 * recolhidos aqui, em "Recursos avançados", para não confundir quem só quer orçar.
 */
export function AdvancedFeatures({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Recursos avançados">
      <details className="group">
        <summary className={`cursor-pointer py-1 ${h2Cls}`}>Recursos avançados</summary>
        <p className="mt-1 mb-0 text-[12.5px] text-zinc-500">
          Agente no PC para fatiar pelo app, ver as impressoras ao vivo, a IA que vigia falhas e avisos no celular. Para orçar, não precisa.
        </p>
        <div className="mt-6 space-y-8">{children}</div>
      </details>
    </section>
  )
}
