import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useRef, useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Project } from '../domain/types'
import { getLocalFile } from '../files/fileStore'
import { compressImage } from '../files/media'
import type { QuoteContext } from '../quote/form'
import { FilesGallery, type PartUpload } from './FilesGallery'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { newPart, newProject } from './record'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

vi.mock('../files/media', async (orig) => ({
  ...(await orig<typeof import('../files/media')>()),
  compressImage: vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })),
  makeThumb: vi.fn(async () => 'data:image/jpeg;base64,AAAA'),
}))
vi.mock('../parser/parseSlicedFile', () => ({ parseSlicedFile: vi.fn(async () => ({ hours: 3, materials: [], warnings: [] })) }))
vi.mock('../printers/PrintToDialog', () => ({
  PrintToDialog: (p: { fileName: string; toolCount: number; projectId?: string; partId?: string; onClose: () => void }) => (
    <div role="dialog" aria-label="Imprimir em…">{`${p.fileName}|${p.toolCount}|${p.projectId}|${p.partId ?? ''}`}<button onClick={p.onClose}>fechar-impressao</button></div>
  ),
}))
vi.mock('../viewer/ViewerModal', () => ({
  ViewerModal: ({ file, onClose, onThumbnail }: { file: { name: string }; onClose: () => void; onThumbnail?: (u: string) => void }) => (
    <div role="dialog" aria-label={file.name}>
      <button onClick={() => onThumbnail?.('data:image/png;base64,THUMB')}>gerar-thumb</button>
      <button onClick={onClose}>Fechar</button>
    </div>
  ),
}))

const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

type Edit = (fn: (p: Project) => Project) => void

// Simula o ProjectScreen: aplica cada patch sobre o estado mais recente. `edit` imita uma edição externa.
function Harness({ initial, deviceId = 'dev-1', spy, partUpload, editRef }: { initial: Project; deviceId?: string; spy?: (p: Project) => void; partUpload?: PartUpload; editRef?: { current: Edit | null } }) {
  const [project, setProject] = useState(initial)
  const latest = useRef(initial)
  const apply: Edit = (fn) => {
    latest.current = fn(latest.current)
    spy?.(latest.current)
    setProject(latest.current)
  }
  useEffect(() => { if (editRef) editRef.current = apply })
  return (
    <FilesGallery
      project={project}
      deviceId={deviceId}
      disabled={false}
      ctx={ctx}
      partUpload={partUpload}
      onChange={async (fn) => apply(fn)}
    />
  )
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

describe('FilesGallery', () => {
  it('anexa um STL: cartão com STL e blob no banco', async () => {
    const spy = vi.fn()
    render(<Harness initial={newProject(ctx)} spy={spy} />)
    await userEvent.upload(screen.getByLabelText('Anexar arquivo'), new File(['solid x'], 'peca.stl'))
    expect(await screen.findByText('peca.stl')).toBeInTheDocument()
    expect(screen.getByText('STL')).toBeInTheDocument()
    const saved = spy.mock.calls.at(-1)![0] as Project
    expect(await getLocalFile(saved.files[0].id)).toBeDefined()
  })

  it('anexa vários arquivos sem perder referências', async () => {
    const spy = vi.fn()
    render(<Harness initial={newProject(ctx)} spy={spy} />)
    await userEvent.upload(screen.getByLabelText('Anexar arquivo'), [new File(['a'], 'a.stl'), new File(['b'], 'b.obj')])
    await screen.findByText('b.obj')
    expect((spy.mock.calls.at(-1)![0] as Project).files).toHaveLength(2)
  })

  it('foto mostra a miniatura', async () => {
    render(<Harness initial={newProject(ctx)} />)
    await userEvent.upload(screen.getByLabelText('Tirar foto'), new File(['x'], 'foto.jpg', { type: 'image/jpeg' }))
    const img = await screen.findByRole('img', { name: 'foto.jpg' })
    expect(img).toHaveAttribute('src', 'data:image/jpeg;base64,AAAA')
  })

  it('arquivo de outro aparelho: selo e clique não abre', async () => {
    const base = newProject(ctx)
    const project = {
      ...base,
      files: [{ id: 'f1', name: 'x.stl', kind: 'stl' as const, mime: '', sizeBytes: 2048, thumbDataUrl: null, deviceId: 'outro', partId: null, createdAt: '2026-01-01T00:00:00.000Z' }],
    }
    render(<Harness initial={project} />)
    expect(screen.getByText('Em outro aparelho')).toBeInTheDocument()
    await userEvent.click(screen.getByText('x.stl'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('local abre o visualizador e grava a miniatura uma vez', async () => {
    const spy = vi.fn()
    render(<Harness initial={newProject(ctx)} spy={spy} />)
    await userEvent.upload(screen.getByLabelText('Anexar arquivo'), new File(['solid x'], 'peca.stl'))
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir peca.stl' }))
    expect(await screen.findByRole('dialog', { name: 'peca.stl' })).toBeInTheDocument()
    await userEvent.click(screen.getByText('gerar-thumb'))
    await userEvent.click(screen.getByText('gerar-thumb'))
    const withThumb = spy.mock.calls.filter(([p]) => (p as Project).files[0].thumbDataUrl === 'data:image/png;base64,THUMB')
    expect(withThumb).toHaveLength(1)
  })

  it('local sem blob mostra aviso', async () => {
    const base = newProject(ctx)
    const project = {
      ...base,
      files: [{ id: 'f1', name: 'x.stl', kind: 'stl' as const, mime: '', sizeBytes: 10, thumbDataUrl: null, deviceId: 'dev-1', partId: null, createdAt: '2026-01-01T00:00:00.000Z' }],
    }
    render(<Harness initial={project} />)
    expect(await screen.findByText('Arquivo não encontrado neste aparelho')).toBeInTheDocument()
  })

  it('remover (com confirmação) apaga o cartão e o blob', async () => {
    const spy = vi.fn()
    render(<Harness initial={newProject(ctx)} spy={spy} />)
    await userEvent.upload(screen.getByLabelText('Anexar arquivo'), new File(['solid x'], 'peca.stl'))
    await screen.findByText('peca.stl')
    const id = (spy.mock.calls.at(-1)![0] as Project).files[0].id
    await userEvent.click(screen.getByRole('button', { name: 'Remover' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(screen.queryByText('peca.stl')).not.toBeInTheDocument())
    expect(await getLocalFile(id)).toBeUndefined()
  })

  it('gcode anexado a uma peça oferece preencher a peça', async () => {
    const spy = vi.fn()
    const base = newProject(ctx)
    const part = newPart(ctx, 'Peça 1')
    const project = { ...base, parts: [part] }
    render(<Harness initial={project} spy={spy} partUpload={{ nonce: 1, partId: part.id, files: [new File([';x'], 'a.gcode')] }} />)
    expect(await screen.findByText('Preencher a peça com este arquivo?')).toBeInTheDocument()
    expect((spy.mock.calls.at(-1)![0] as Project).parts[0].fileIds).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Sim' }))
    await waitFor(() => expect((spy.mock.calls.at(-1)![0] as Project).parts[0].printHours).toBe(3))
  })

  it('edição feita durante um anexo em andamento é preservada', async () => {
    let release: () => void = () => {}
    vi.mocked(compressImage).mockImplementationOnce(
      () => new Promise<Blob>((resolve) => { release = () => resolve(new Blob([new Uint8Array([1])], { type: 'image/jpeg' })) }),
    )
    const editRef: { current: Edit | null } = { current: null }
    const spy = vi.fn()
    render(<Harness initial={newProject(ctx)} spy={spy} editRef={editRef} />)
    await userEvent.upload(screen.getByLabelText('Tirar foto'), new File(['x'], 'foto.jpg', { type: 'image/jpeg' }))
    act(() => editRef.current!((p) => ({ ...p, notes: 'editado durante o anexo' })))
    await waitFor(() => expect(release).not.toBe(undefined))
    release()
    await screen.findByRole('img', { name: 'foto.jpg' })
    const last = spy.mock.calls.at(-1)![0] as Project
    expect(last.notes).toBe('editado durante o anexo')
    expect(last.files).toHaveLength(1)
  })

  it('miniatura não é perdida por um anexo posterior', async () => {
    const editRef: { current: Edit | null } = { current: null }
    const spy = vi.fn()
    render(<Harness initial={newProject(ctx)} spy={spy} editRef={editRef} />)
    await userEvent.upload(screen.getByLabelText('Anexar arquivo'), new File(['solid x'], 'peca.stl'))
    await userEvent.click(await screen.findByRole('button', { name: 'Abrir peca.stl' }))
    await userEvent.click(await screen.findByText('gerar-thumb'))
    await userEvent.upload(screen.getByLabelText('Anexar arquivo'), new File(['solid y'], 'outra.stl'))
    await screen.findByText('outra.stl')
    const last = spy.mock.calls.at(-1)![0] as Project
    expect(last.files).toHaveLength(2)
    expect(last.files[0].thumbDataUrl).toBe('data:image/png;base64,THUMB')
  })

  it('G-code local tem "Imprimir em…" com o número de ferramentas do arquivo; STL não tem', async () => {
    vi.mocked(parseSlicedFile).mockResolvedValueOnce({ materials: [{ grams: 1 }, { grams: 2 }], warnings: [] })
    const base = newProject(ctx)
    const part = newPart(ctx, 'Peça 1')
    render(<Harness initial={{ ...base, parts: [part] }} partUpload={{ nonce: 1, partId: part.id, files: [new File([';x'], 'a.gcode'), new File(['solid'], 'b.stl')] }} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Imprimir a.gcode em…' }))
    expect(await screen.findByRole('dialog', { name: 'Imprimir em…' })).toHaveTextContent(`a.gcode|2|${base.id}|${part.id}`)
    expect(screen.queryByRole('button', { name: 'Imprimir b.stl em…' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByText('fechar-impressao'))
    expect(screen.queryByRole('dialog', { name: 'Imprimir em…' })).not.toBeInTheDocument()
  })
})
