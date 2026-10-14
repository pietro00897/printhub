export interface MachineInput {
  materials: { grams: number; pricePerKgCents: number }[]
  printHours: number
  printer: { powerW: number; purchaseCents: number; lifeHours: number; maintenanceCentsPerHour: number }
  energyCentsPerKwh: number
}

// Valores sem arredondar (centavos fracionários), para uma cópia, sem falha.
export function machineCost(i: MachineInput): { filament: number; energy: number; wear: number } {
  const filament = i.materials.reduce((sum, m) => sum + (m.grams * m.pricePerKgCents) / 1000, 0)
  const energy = i.printHours * (i.printer.powerW / 1000) * i.energyCentsPerKwh
  const wearPerHour = (i.printer.lifeHours > 0 ? i.printer.purchaseCents / i.printer.lifeHours : 0) + i.printer.maintenanceCentsPerHour
  const wear = i.printHours * wearPerHour
  return { filament, energy, wear }
}
