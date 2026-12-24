import { render, screen } from '@testing-library/react'
import { useState } from 'react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import { calculateQuote } from '../calc/calculateQuote'
import type { ItemImage, Quote } from '../domain/types'
import { ChunkLoadError } from '../platform/loadChunk'
import { emptyForm, type QuoteContext } from './form'
import { ItemImageField } from './ItemImageField'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { TEST_PRINTERS } from '../test/fixtures'

const mocks = vi.hoisted(() => {
  class ImageError extends Error {}
  return {
    ImageError,
    imageFromUpload: vi.fn(),
    imageFromModel: vi.fn(),
  }
})
vi.mock('./itemImage', () => ({
  ImageError: mocks.ImageError,
  imageFromUpload: mocks.imageFromUpload,
  imageFromModel: mocks.imageFromModel,
  modelKindOf: (n: string) => (n.endsWith('.stl') ? 'stl' : null),
}))
vi.mock('../viewer/ViewerModal', () => ({
  ViewerModal: ({ onCapture }: { onCapture?: (d: string) => void }) => (
    <button type="button" onClick={() => onCapture?.('data:image/jpeg;base64,ANGLE')}>captura-simulada</button>
  ),
}))

const upload: ItemImage = { dataUrl: 'data:image/jpeg;base64,UP', source: 'upload' }
const model: ItemImage = { dataUrl: 'data:image/jpeg;base64,MODEL', source: 'model' }

beforeEach(() => {
  mocks.imageFromUpload.mockReset().mockResolvedValue(upload)
  mocks.imageFromModel.mockReset().mockResolvedValue(model)
})

describe('ItemImageField', () => {
  it('Enviar foto entrega a imagem de upload', async () => {
    const onChange = vi.fn()
    render(<ItemImageField image={null} colorHex="#B8862B" disabled={false} onChange={onChange} />)
    const file = new File(['x'], 'foto.jpg', { type: 'image/jpeg' })
    await userEvent.upload(screen.getByLabelText('Enviar foto'), file)
    expect(mocks.imageFromUpload).toHaveBeenCalledWith(file)
    expect(onChange).toHaveBeenCalledWith(upload)
  })

  it('Gerar do modelo entrega a imagem do modelo com a cor do filamento', async () => {
    const onChange = vi.fn()
    render(<ItemImageField image={null} colorHex="#112233" disabled={false} onChange={onChange} />)
    const file = new File(['solid'], 'peca.stl')
    await userEvent.upload(screen.getByLabelText('Gerar do modelo'), file)
    expect(mocks.imageFromModel).toHaveBeenCalledWith(file, '#112233')
    expect(onChange).toHaveBeenCalledWith(model)
  })

  it('depois de gerar do modelo, Ajustar ângulo abre o visualizador e a captura vira a imagem', async () => {
    const onChange = vi.fn()
    function Harness() {
      return <Stateful onChange={onChange} />
    }
    function Stateful({ onChange }: { onChange: (i: ItemImage | null) => void }) {
      const [img, setImg] = useState<ItemImage | null>(null)
      return <ItemImageField image={img} colorHex="#B8862B" disabled={false} onChange={(i) => { setImg(i); onChange(i) }} />
    }
    render(<Harness />)
    await userEvent.upload(screen.getByLabelText('Gerar do modelo'), new File(['solid'], 'peca.stl'))
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustar ângulo' }))
    await userEvent.click(await screen.findByRole('button', { name: 'captura-simulada' }))
    expect(onChange).toHaveBeenLastCalledWith({ dataUrl: 'data:image/jpeg;base64,ANGLE', source: 'model' })
  })

  it('imagem de upload não oferece Ajustar ângulo', () => {
    render(<ItemImageField image={upload} colorHex="#B8862B" disabled={false} onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Ajustar ângulo' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Trocar' })).toBeInTheDocument()
  })

  it('Remover entrega null', async () => {
    const onChange = vi.fn()
    render(<ItemImageField image={upload} colorHex="#B8862B" disabled={false} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: 'Remover' }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('ImageError mostra a mensagem ligada ao campo', async () => {
    mocks.imageFromUpload.mockRejectedValue(new mocks.ImageError('Imagem grande demais.'))
    const onChange = vi.fn()
    render(<ItemImageField image={null} colorHex="#B8862B" disabled={false} onChange={onChange} />)
    const input = screen.getByLabelText('Enviar foto')
    await userEvent.upload(input, new File(['x'], 'f.jpg', { type: 'image/jpeg' }))
    const msg = await screen.findByText('Imagem grande demais.')
    expect(input).toHaveAttribute('aria-describedby', msg.id)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('falha ao baixar o pedaço do modelo mostra o texto de conexão', async () => {
    mocks.imageFromModel.mockRejectedValue(new ChunkLoadError())
    const onChange = vi.fn()
    render(<ItemImageField image={null} colorHex="#B8862B" disabled={false} onChange={onChange} />)
    await userEvent.upload(screen.getByLabelText('Gerar do modelo'), new File(['solid'], 'peca.stl'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível gerar a imagem. Verifique a conexão e tente de novo.')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('mostra Gerando imagem… e desativa os botões enquanto processa', async () => {
    let finish: (i: ItemImage) => void = () => {}
    mocks.imageFromUpload.mockReturnValue(new Promise<ItemImage>((r) => { finish = r }))
    render(<ItemImageField image={null} colorHex="#B8862B" disabled={false} onChange={() => {}} />)
    await userEvent.upload(screen.getByLabelText('Enviar foto'), new File(['x'], 'f.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByText('Gerando imagem…')).toBeInTheDocument()
    expect(screen.getByLabelText('Enviar foto')).toBeDisabled()
    expect(screen.getByLabelText('Gerar do modelo')).toBeDisabled()
    finish(upload)
    await screen.findByLabelText('Enviar foto')
  })

  it('disabled desativa tudo', () => {
    const { rerender } = render(<ItemImageField image={null} colorHex="#B8862B" disabled onChange={() => {}} />)
    expect(screen.getByLabelText('Enviar foto')).toBeDisabled()
    expect(screen.getByLabelText('Gerar do modelo')).toBeDisabled()
    rerender(<ItemImageField image={upload} colorHex="#B8862B" disabled onChange={() => {}} />)
    expect(screen.getByRole('button', { name: 'Trocar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Remover' })).toBeDisabled()
  })

  it('a miniatura mostra a imagem inteira numa caixa 16:10 (VZ2)', () => {
    render(<ItemImageField image={upload} colorHex="#B8862B" disabled={false} onChange={() => {}} />)
    const img = screen.getByRole('img', { name: 'Imagem do item' })
    expect(img).toHaveClass('object-contain', 'w-40', 'h-25')
    expect(img).not.toHaveClass('object-cover')
  })

  it('o alt da miniatura traz o nome do item', () => {
    render(<ItemImageField image={upload} itemName="Vaso" colorHex="#B8862B" disabled={false} onChange={() => {}} />)
    expect(screen.getByRole('img', { name: 'Imagem do item: Vaso' })).toBeInTheDocument()
  })

  it('Trocar e Remover têm alvo de toque de 44 px', () => {
    render(<ItemImageField image={upload} colorHex="#B8862B" disabled={false} onChange={() => {}} />)
    expect(screen.getByRole('button', { name: 'Trocar' })).toHaveClass('min-h-11')
    expect(screen.getByRole('button', { name: 'Remover' })).toHaveClass('min-h-11')
  })
})

describe('ItemImageField no QuickQuoteEditor', () => {
  const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

  it('sem imagem: botões de Imagem, Estilo do PDF e dica; sem o switch', () => {
    render(<QuickQuoteEditor ctx={ctx} />)
    expect(screen.getByLabelText('Enviar foto')).toBeInTheDocument()
    expect(screen.getByLabelText('Estilo do PDF')).toHaveValue('')
    expect(screen.getByText('Sem imagens, o PDF sai no estilo Placa.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Mostrar imagens no PDF')).toBeNull()
  })

  it('com imagem no item 1: switch marcado e Vitrine grava o estilo do PDF', async () => {
    mocks.imageFromUpload.mockResolvedValue(upload)
    render(<QuickQuoteEditor ctx={ctx} />)
    await userEvent.upload(screen.getByLabelText('Enviar foto'), new File(['x'], 'f.jpg', { type: 'image/jpeg' }))
    const sw = await screen.findByLabelText('Mostrar imagens no PDF')
    expect(sw).toBeChecked()
    expect(screen.queryByText('Sem imagens, o PDF sai no estilo Placa.')).toBeNull()
    await userEvent.selectOptions(screen.getByLabelText('Estilo do PDF'), 'Vitrine')
    expect(screen.getByLabelText('Estilo do PDF')).toHaveValue('vitrine')
    await userEvent.click(sw)
    expect(sw).not.toBeChecked()
  })

  it('o switch volta a ligar sozinho quando o primeiro item ganha imagem de novo', async () => {
    render(<QuickQuoteEditor ctx={ctx} />)
    await userEvent.upload(screen.getByLabelText('Enviar foto'), new File(['x'], 'f.jpg', { type: 'image/jpeg' }))
    await userEvent.click(await screen.findByLabelText('Mostrar imagens no PDF'))
    await userEvent.click(screen.getByRole('button', { name: 'Remover' }))
    await userEvent.upload(screen.getByLabelText('Enviar foto'), new File(['x'], 'g.jpg', { type: 'image/jpeg' }))
    expect(await screen.findByLabelText('Mostrar imagens no PDF')).toBeChecked()
  })

  it('orçamento congelado mostra a miniatura do snapshot, desativada', () => {
    const base = emptyForm(ctx)
    const item = base.items[0]
    const quote = {
      id: 'q1', customer: '', description: 'Vaso', quantity: 1, channelId: ctx.channels[0].id, printerId: ctx.printers[0].id,
      printHours: 1, laborHours: 0, packagingCents: 0, shippingCents: 0, materials: [{ filamentId: ctx.filaments[0].id, grams: 10 }],
      items: [{ id: item.id, name: 'Vaso', printerId: ctx.printers[0].id, printHours: 1, laborHours: 0, quantity: 1, materials: [{ filamentId: ctx.filaments[0].id, grams: 10 }], unitPriceCents: null }],
      overrides: {}, finalPriceCents: 9900, status: 'sent', publicToken: 't', pdfUrl: null, createdAt: '', updatedAt: '', deleted: false,
      snapshot: {
        breakdown: calculateQuote({
          materials: [{ grams: 10, pricePerKgCents: 10000 }], printHours: 1, laborHours: 0, quantity: 1, packagingCents: 0, shippingCents: 0,
          printer: ctx.printers[0], channel: ctx.channels[0], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0, finalPriceCents: 9900,
        }),
        printerName: '', channelName: '', materials: [], energyCentsPerKwh: 90, laborCentsPerHour: 0, failureRatePct: 0, marginPct: 0,
        items: [{ itemId: item.id, name: 'Vaso', quantity: 1, unitPriceCents: 9900, subtotalCents: 9900, costCents: 5000, imageDataUrl: 'data:image/jpeg;base64,SNAP' }],
      },
    } as unknown as Quote
    render(<QuickQuoteEditor ctx={ctx} initial={quote} />)
    expect(screen.getByRole('img', { name: 'Imagem do item: Vaso' })).toHaveAttribute('src', 'data:image/jpeg;base64,SNAP')
    expect(screen.getByRole('button', { name: 'Remover' })).toBeDisabled()
    expect(screen.getByLabelText('Estilo do PDF')).toBeDisabled()
  })

  it('o item vazio inicial não tem imagem', () => {
    expect(emptyForm(ctx).items[0].image).toBeNull()
  })
})

describe('ItemImageField no celular', () => {
  it('separa Tirar foto (câmera) de Escolher da galeria', async () => {
    const width = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 })
    try {
      const onChange = vi.fn()
      render(<ItemImageField image={null} colorHex="#B8862B" disabled={false} onChange={onChange} />)
      expect(screen.getByLabelText('Tirar foto')).toHaveAttribute('capture', 'environment')
      const gallery = screen.getByLabelText('Escolher da galeria')
      expect(gallery).not.toHaveAttribute('capture')
      await userEvent.upload(gallery, new File(['x'], 'f.jpg', { type: 'image/jpeg' }))
      expect(onChange).toHaveBeenCalledWith(upload)
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
    }
  })
})
