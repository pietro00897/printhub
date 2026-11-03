import { hasCapability, presetOptions, printerSlicer } from '../agents/agentsClient'
import type { Agent, PrinterProfile } from '../domain/types'

/** Aviso de perfis: `message` sem ponto final; o link abre a Config na impressora. */
export interface PresetsIssue {
  message: string
  linkLabel: string
  ariaLabel: string
}

const filled = (v: string | undefined) => !!v && v.trim() !== ''

/** Regra 1: faltam perfil de máquina e/ou de processo na impressora (dado local, vale offline). */
export function checkMissingPresets(printer: PrinterProfile): PresetsIssue | null {
  const noMachine = !filled(printer.slicePresets?.machine)
  const noProcess = !filled(printer.slicePresets?.process)
  if (!noMachine && !noProcess) return null
  const what = noMachine && noProcess ? 'sem perfis de fatiamento' : noMachine ? 'sem perfil de máquina' : 'sem perfil de processo'
  return {
    message: `A ${printer.name} está ${what}`,
    linkLabel: 'Escolher em Config',
    ariaLabel: `Escolher perfis da ${printer.name} em Config (abre em nova aba)`,
  }
}

/** Regra 4: perfil escolhido que nenhum agente capaz publicou (só vale quando a lista publicada não é vazia). */
export function checkUnknownPreset(printer: PrinterProfile, agents: Agent[], now: number = Date.now()): PresetsIssue | null {
  const slicer = printerSlicer(printer)
  const capable = agents.filter((a) => hasCapability([a], `slice:${slicer}`, now))
  for (const kind of ['machine', 'process', 'filament'] as const) {
    const name = printer.slicePresets?.[kind]
    if (!filled(name)) continue
    const options = presetOptions(capable, slicer, kind)
    if (options.length > 0 && !options.includes(name!)) {
      return {
        message: `O perfil “${name}” não está em nenhum agente`,
        linkLabel: 'Trocar em Config',
        ariaLabel: `Trocar perfis da ${printer.name} em Config (abre em nova aba)`,
      }
    }
  }
  return null
}
