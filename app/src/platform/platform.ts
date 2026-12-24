import { Capacitor } from '@capacitor/core'

export type AppPlatform = 'windows' | 'android' | 'web'

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export function appPlatform(): AppPlatform {
  if (isTauri()) return 'windows'
  if (Capacitor.getPlatform() === 'android') return 'android'
  return 'web'
}
