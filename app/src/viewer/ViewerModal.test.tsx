import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileRef } from '../domain/types'
import { ViewerModal } from './ViewerModal'

const webgl = vi.hoisted(() => ({ ok: true }))
vi.mock('./webgl', () => ({ hasWebGL: () => webgl.ok }))
const mv = vi.hoisted(() => ({ renderer: null as null | ((c: string) => Promise<string>) }))
vi.mock('./ModelViewer', async () => {
  const React = await import('react')
  return {
    ModelViewer: ({ kind, renderRef }: { kind: string; renderRef?: { current: ((c: string) => Promise<string>) | null } }) => {
      React.useEffect(() => { if (renderRef && mv.renderer) renderRef.current = mv.renderer }, [renderRef])
      return <div>modelo-{kind}<canvas /></div>
    },
  }
})
vi.mock('../files/media', async (orig) => ({ ...(await orig<typeof import('../files/media')>()), captureCanvas: () => 'data:image/jpeg;base64,CAP' }))
vi.mock('./GcodeViewer', () => ({ GcodeViewer: ({ latin1 }: { latin1?: boolean }) => <div>gcode-{String(!!latin1)}</div> }))

const file = (kind: FileRef['kind'], name = 'a.stl'): FileRef => ({
  id: 'f1', name, kind, mime: kind === 'photo' ? 'image/jpeg' : '', sizeBytes: 1,
  thumbDataUrl: null, deviceId: 'd', partId: null, createdAt: '2026-01-01T00:00:00.000Z',
})
const data = new ArrayBuffer(4)

describe('ViewerModal', () => {
  beforeEach(() => {
    webgl.ok = true
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
  })

  it('roteia modelos 3D', async () => {
    render(<ViewerModal file={file('obj', 'a.obj')} data={data} onClose={() => {}} />)
    expect(screen.getByRole('dialog', { name: 'a.obj' })).toBeInTheDocument()
    expect(await screen.findByText('modelo-obj')).toBeInTheDocument()
  })

  it('roteia G-code e usa latin1 para .gx', async () => {
    render(<ViewerModal file={file('gcode', 'a.gx')} data={data} onClose={() => {}} />)
    expect(await screen.findByText('gcode-true')).toBeInTheDocument()
  })

  it('mostra aviso sem WebGL', () => {
    webgl.ok = false
    render(<ViewerModal file={file('stl')} data={data} onClose={() => {}} />)
    expect(screen.getByText('Este aparelho não suporta visualização 3D.')).toBeInTheDocument()
  })

  it('mostra foto', async () => {
    render(<ViewerModal file={file('photo', 'f.jpg')} data={data} onClose={() => {}} />)
    expect(await screen.findByRole('img', { name: 'f.jpg' })).toHaveAttribute('src', 'blob:x')
  })

  it('outro tipo não tem visualização', () => {
    render(<ViewerModal file={file('other', 'a.txt')} data={data} onClose={() => {}} />)
    expect(screen.getByText('Sem visualização para este tipo.')).toBeInTheDocument()
  })

  it('Fechar chama onClose', () => {
    const onClose = vi.fn()
    render(<ViewerModal file={file('other')} data={data} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('sem onCapture não mostra Usar esta imagem', async () => {
    render(<ViewerModal file={file('stl')} data={data} onClose={() => {}} />)
    await screen.findByText('modelo-stl')
    expect(screen.queryByRole('button', { name: 'Usar esta imagem' })).toBeNull()
  })

  it('com onCapture, Usar esta imagem entrega a captura da cena', async () => {
    const onCapture = vi.fn()
    render(<ViewerModal file={file('stl')} data={data} onClose={() => {}} onCapture={onCapture} />)
    await screen.findByText('modelo-stl')
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta imagem' }))
    expect(onCapture).toHaveBeenCalledWith('data:image/jpeg;base64,CAP')
  })

  it('com colorHex, Usar esta imagem renderiza o ângulo atual com a cor do filamento', async () => {
    const renderer = vi.fn(async () => 'data:image/jpeg;base64,RENDER')
    mv.renderer = renderer
    const onCapture = vi.fn()
    render(<ViewerModal file={file('stl')} data={data} onClose={() => {}} onCapture={onCapture} colorHex="#12ab34" />)
    await screen.findByText('modelo-stl')
    fireEvent.click(screen.getByRole('button', { name: 'Usar esta imagem' }))
    await waitFor(() => expect(onCapture).toHaveBeenCalledWith('data:image/jpeg;base64,RENDER'))
    expect(renderer).toHaveBeenCalledWith('#12ab34')
    mv.renderer = null
  })
})
