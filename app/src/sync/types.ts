export interface RemoteRecord {
  kind: string
  id: string
  data: unknown
  updated_at: string
  deleted: boolean
  synced_at: string
}

export type PushItem = Omit<RemoteRecord, 'synced_at'>

export interface RemoteStore {
  push(items: PushItem[]): Promise<void>
  pullSince(cursor: string | null, limit: number): Promise<RemoteRecord[]>
}
