export function parseDurationToHours(text: string): number | undefined {
  let total = 0
  let found = false
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*([dhms])(?![a-z])/g)) {
    found = true
    const v = Number(m[1])
    total += m[2] === 'd' ? v * 24 : m[2] === 'h' ? v : m[2] === 'm' ? v / 60 : v / 3600
  }
  return found ? total : undefined
}

export function parseHoursInput(text: string): number | undefined {
  const t = text.trim().toLowerCase().replace(',', '.')
  if (!t) return undefined
  const hm = /^(\d+)\s*(?:h|horas?)\s*(?:(\d{1,2})\s*(?:m|min|minutos?)?)?$/.exec(t)
  if (hm) {
    const min = hm[2] ? Number(hm[2]) : 0
    return min < 60 ? Number(hm[1]) + min / 60 : undefined
  }
  const onlyMin = /^(\d+)\s*(?:m|min|minutos?)$/.exec(t)
  if (onlyMin) return Number(onlyMin[1]) / 60
  const colon = /^(\d+):(\d{1,2})$/.exec(t)
  if (colon) return Number(colon[1]) + Number(colon[2]) / 60
  const n = Number(t)
  if (Number.isFinite(n) && n >= 0) return n
  return parseDurationToHours(t)
}

export function formatHours(hours: number): string {
  const totalMin = Math.round(hours * 60)
  return `${Math.floor(totalMin / 60)}h${String(totalMin % 60).padStart(2, '0')}`
}
