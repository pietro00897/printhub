import { useLiveQuery } from 'dexie-react-hooks'
import { repo } from '../db/repo'
import { SEED_SETTINGS, SETTINGS_ID } from '../db/seeds'
import type { CostSettings, Filament, Location } from '../domain/types'
import { buildSpoolViews, stockByFilament, type SpoolView } from './stock'

export interface StockData {
  views: SpoolView[]
  locations: Location[]
  filaments: Filament[]
  byFilament: Map<string, number>
  settings: CostSettings
}

export function useStock(): StockData | undefined {
  return useLiveQuery(async () => {
    const [spools, events, locations, filaments, settings] = await Promise.all([
      repo.spools.list(),
      repo.spoolEvents.list(),
      repo.locations.list(),
      repo.filaments.list(),
      repo.settings.get(SETTINGS_ID),
    ])
    const views = buildSpoolViews(spools, events)
    return {
      views,
      locations: locations.sort((a, b) => a.order - b.order),
      filaments,
      byFilament: stockByFilament(views),
      settings: settings ?? SEED_SETTINGS,
    }
  }, [])
}
