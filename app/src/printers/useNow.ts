import { useEffect, useState } from 'react'

/** Relógio que re-renderiza a cada `intervalMs` (para ler "agora" sem chamar Date.now() no render). */
export function useNow(intervalMs = 5000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
