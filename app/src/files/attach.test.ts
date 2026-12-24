import { beforeEach, afterEach, expect, test, vi } from 'vitest'
import { PrintHubDB } from '../db/db'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { newPart, newProject } from '../project/record'
import type { QuoteContext } from '../quote/form'
import { attachFile, isLocal, removeAttachment, setThumbnail } from './attach'
import { getLocalFile } from './fileStore'
import * as media from './media'
import { TEST_PRINTERS } from '../test/fixtures'

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

let db: PrintHubDB
beforeEach(() => {
  db = new PrintHubDB(`at-${crypto.randomUUID()}`)
})
afterEach(() => vi.restoreAllMocks())

function project() {
  const p = newProject(ctx)
  return { ...p, parts: [{ ...newPart(ctx), id: 'part1' }] }
}

test('anexa um arquivo 3D sem thumb, guarda os bytes e liga à peça', async () => {
  const file = new File([new Uint8Array([1, 2, 3])], 'caixa.stl', { type: 'model/stl' })
  const p = project()
  const next = await attachFile(p, file, { partId: 'part1', deviceId: 'dev' }, db)
  expect(next.files).toHaveLength(1)
  const ref = next.files[0]
  expect(ref).toMatchObject({ name: 'caixa.stl', kind: 'stl', sizeBytes: 3, thumbDataUrl: null, deviceId: 'dev', partId: 'part1' })
  expect(next.parts[0].fileIds).toEqual([ref.id])
  expect(p.files).toHaveLength(0)
  const stored = await getLocalFile(ref.id, db)
  expect(Array.from(new Uint8Array(stored!.data))).toEqual([1, 2, 3])
})

test('sem peça não altera part.fileIds', async () => {
  const file = new File(['x'], 'a.gcode')
  const next = await attachFile(project(), file, { deviceId: 'dev' }, db)
  expect(next.files[0].partId).toBeNull()
  expect(next.parts[0].fileIds).toEqual([])
})

test('foto é comprimida e ganha miniatura', async () => {
  const jpeg = new Blob([new Uint8Array([9, 9])], { type: 'image/jpeg' })
  vi.spyOn(media, 'compressImage').mockResolvedValue(jpeg)
  vi.spyOn(media, 'makeThumb').mockResolvedValue('data:image/jpeg;base64,T')
  const file = new File([new Uint8Array(100)], 'foto.png', { type: 'image/png' })
  const next = await attachFile(project(), file, { deviceId: 'dev' }, db)
  const ref = next.files[0]
  expect(ref).toMatchObject({ kind: 'photo', mime: 'image/jpeg', sizeBytes: 2, thumbDataUrl: 'data:image/jpeg;base64,T' })
  expect((await getLocalFile(ref.id, db))!.data.byteLength).toBe(2)
})

test('removeAttachment apaga o blob e tira dos dois lugares', async () => {
  const next = await attachFile(project(), new File(['x'], 'a.stl'), { partId: 'part1', deviceId: 'dev' }, db)
  const id = next.files[0].id
  const after = await removeAttachment(next, id, db)
  expect(after.files).toEqual([])
  expect(after.parts[0].fileIds).toEqual([])
  expect(await getLocalFile(id, db)).toBeUndefined()
})

test('setThumbnail e isLocal', async () => {
  const next = await attachFile(project(), new File(['x'], 'a.stl'), { deviceId: 'dev' }, db)
  const id = next.files[0].id
  expect(setThumbnail(next, id, 'data:t').files[0].thumbDataUrl).toBe('data:t')
  expect(isLocal(next.files[0], 'dev')).toBe(true)
  expect(isLocal(next.files[0], 'other')).toBe(false)
})
