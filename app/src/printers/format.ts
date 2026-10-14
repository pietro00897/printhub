export function formatTemp(current: number | null, target: number | null): string {
  if (current == null) return '—'
  const c = Math.round(current)
  return target != null && target > 0 ? `${c}/${Math.round(target)} °C` : `${c} °C`
}

/** 3900 s -> "1h 05min"; abaixo de 1 h -> "12min". */
export function formatRemaining(seconds: number | null): string {
  if (seconds == null || seconds < 0) return '—'
  const totalMin = Math.round(seconds / 60)
  if (totalMin < 1) return '<1min'
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${m}min`
}

export function formatAgo(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 60) return `há ${s} s`
  if (s < 3600) return `há ${Math.floor(s / 60)} min`
  if (s < 86_400) return `há ${Math.floor(s / 3600)} h`
  return `há ${Math.floor(s / 86_400)} d`
}
