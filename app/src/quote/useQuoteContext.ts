import { useLiveQuery } from 'dexie-react-hooks'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import type { QuoteContext } from './form'

export function useQuoteContext(): QuoteContext | undefined {
  return useLiveQuery(async () => {
    const [printers, filaments, channels, settings] = await Promise.all([
      repo.printers.list(),
      repo.filaments.list(),
      repo.channels.list(),
      repo.settings.get(SETTINGS_ID),
    ])
    return settings ? { printers, filaments, channels, settings } : undefined
  })
}
