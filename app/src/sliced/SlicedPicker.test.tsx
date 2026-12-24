import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ list: vi.fn(), thumbs: vi.fn(), download: vi.fn() }))
vi.mock('./slicedClient', async (orig) => ({
  ...(await orig<typeof import('./slicedClient')>()),
  listSlicedFiles: h.list,
  thumbUrls: h.thumbs,
  downloadSlicedFile: h.download,
}))

import { SlicedError, type SlicedFile } from './slicedClient'
import { chooseLabel } from './pickerText'
import { SlicedPicker, SlicedPickerDialog } from './SlicedPicker'

const file = (id: string, name = id): SlicedFile => ({
  id, agentId: null, source: 'folder', fileName: `${name}.gcode`, projectName: name, storagePath: `u/${id}`, thumbPath: null,
  materials: [], hours: null, printerModel: null, warnings: [], sizeBytes: 1, createdAt: '2026-01-01T10:00:00Z',
})
const three = [file('a', 'Alfa'), file('b', 'Beta'), file('c', 'Gama')]

beforeEach(() => {
  vi.clearAllMocks()
  h.thumbs.mockResolvedValue(new Map())
  h.list.mockResolvedValue(three)
  h.download.mockImplementation(async (f: SlicedFile) => new File(['x'], `${f.projectName}.gcode`))
})

function setup(extra: Partial<React.ComponentProps<typeof SlicedPicker>> = {}) {
  const onDone = vi.fn()
  const onCancel = vi.fn()
  render(
    <div>
      <SlicedPicker actionLabel={chooseLabel} cancelLabel="Cancelar" onCancel={onCancel} onDone={onDone} {...extra} />
    </div>,
  )
  return { onDone, onCancel }
}
const main = () => screen.getByRole('button', { name: /^(Usar|Baixando|Tentar)/ })

test('a linha inteira marca e a contagem e o botão acompanham', async () => {
  setup()
  await screen.findByRole('list', { name: 'Fatiados' })
  expect(screen.getByRole('status')).toHaveTextContent('Nenhum selecionado.')
  expect(main()).toBeDisabled()
  await userEvent.click(screen.getByText('Alfa')) // clique no texto, não na caixa
  expect(screen.getByRole('checkbox', { name: 'Alfa' })).toBeChecked()
  expect(screen.getByRole('status')).toHaveTextContent('1 selecionado.')
  expect(main()).toHaveTextContent('Usar este arquivo')
  expect(main()).toBeEnabled()
  await userEvent.click(screen.getByText('Gama'))
  expect(screen.getByRole('status')).toHaveTextContent('2 selecionados.')
  expect(main()).toHaveTextContent('Usar 2 arquivos')
  await userEvent.click(screen.getByText('Alfa'))
  expect(screen.getByRole('status')).toHaveTextContent('1 selecionado.')
})

test('baixa na ordem da lista, mostra "Baixando 1 de 2…" e entrega os arquivos', async () => {
  let release!: () => void
  h.download.mockImplementationOnce(() => new Promise<File>((res) => { release = () => res(new File(['x'], 'Beta.gcode')) }))
  const { onDone } = setup()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Gama'))
  await userEvent.click(screen.getByText('Beta'))
  await userEvent.click(main())
  expect(main()).toHaveTextContent('Baixando 1 de 2…')
  expect(main()).toBeDisabled()
  expect(main()).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByText('Baixando…')).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: 'Beta' })).toBeDisabled()
  release()
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
  expect(onDone.mock.calls[0][0].map((f: File) => f.name)).toEqual(['Beta.gcode', 'Gama.gcode'])
})

test('falha: alerta, "Tentar de novo" baixa só o que falhou e "Continuar com N" segue com os baixados', async () => {
  h.download.mockImplementation(async (f: SlicedFile) => {
    if (f.id === 'b') throw new SlicedError('offline', 'Sem internet')
    return new File(['x'], `${f.projectName}.gcode`)
  })
  const { onDone } = setup()
  await screen.findByRole('list', { name: 'Fatiados' })
  for (const n of ['Alfa', 'Beta', 'Gama']) await userEvent.click(screen.getByText(n))
  await userEvent.click(main())
  expect(await screen.findByRole('alert')).toHaveTextContent('Não consegui baixar 1 de 3 arquivos. Confira a internet.')
  expect(screen.getByText('Não consegui baixar.')).toBeInTheDocument()
  expect(onDone).not.toHaveBeenCalled()
  expect(main()).toHaveTextContent('Tentar de novo')
  expect(main()).toHaveFocus()
  expect(screen.getByRole('button', { name: 'Continuar com 2' })).toBeInTheDocument()

  h.download.mockClear()
  await userEvent.click(main())
  await screen.findByRole('alert')
  expect(h.download).toHaveBeenCalledTimes(1)
  expect(h.download.mock.calls[0][0].id).toBe('b')

  await userEvent.click(screen.getByRole('button', { name: 'Continuar com 2' }))
  expect(onDone.mock.calls[0][0].map((f: File) => f.name)).toEqual(['Alfa.gcode', 'Gama.gcode'])
})

test('tentar de novo com sucesso entrega todos, inclusive os já baixados', async () => {
  let fail = true
  h.download.mockImplementation(async (f: SlicedFile) => {
    if (f.id === 'b' && fail) throw new SlicedError('offline', 'x')
    return new File(['x'], `${f.projectName}.gcode`)
  })
  const { onDone } = setup()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Alfa'))
  await userEvent.click(screen.getByText('Beta'))
  await userEvent.click(main())
  await screen.findByRole('alert')
  expect(screen.getByRole('alert')).toHaveTextContent('Não consegui baixar 1 de 2 arquivos.')
  fail = false
  await userEvent.click(main())
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce())
  expect(onDone.mock.calls[0][0].map((f: File) => f.name)).toEqual(['Alfa.gcode', 'Beta.gcode'])
})

test('estados: carregando, vazio curto, offline e erro', async () => {
  h.list.mockImplementation(() => new Promise(() => {}))
  const { unmount } = render(<SlicedPicker actionLabel={chooseLabel} onDone={() => {}} />)
  expect(screen.getByText('Carregando fatiados…')).toBeInTheDocument()
  unmount()
  h.list.mockResolvedValue([])
  const r2 = render(<SlicedPicker actionLabel={chooseLabel} onDone={() => {}} />)
  expect(await screen.findByText('Nenhum fatiado ainda. Eles aparecem aqui quando o agente do PrintHub está rodando no seu computador.')).toBeInTheDocument()
  r2.unmount()
  h.list.mockRejectedValue(new SlicedError('offline', 'Sem internet'))
  const r3 = render(<SlicedPicker actionLabel={chooseLabel} onDone={() => {}} />)
  expect(await screen.findByText(/Sem internet\. Os fatiados ficam na nuvem/)).toBeInTheDocument()
  r3.unmount()
  h.list.mockRejectedValue(new SlicedError('unavailable', 'A nuvem não está disponível agora.'))
  render(<SlicedPicker actionLabel={chooseLabel} onDone={() => {}} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('A nuvem não está disponível agora.')
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
})

test('SlicedPickerDialog: título, subtítulo, Esc fecha', async () => {
  const onClose = vi.fn()
  render(<SlicedPickerDialog onClose={onClose} onFiles={() => {}} />)
  const dialog = screen.getByRole('dialog', { name: 'Escolher dos recentes' })
  expect(dialog).toHaveAccessibleDescription('Fatiados que o agente copiou. Marque um ou mais.')
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledOnce()
})

test('rodapé do dialog: status em linha inteira no celular e botões lado a lado', async () => {
  setup()
  await screen.findByRole('list', { name: 'Fatiados' })
  expect(screen.getByRole('status').parentElement).toHaveClass('w-full', 'md:w-auto', 'md:flex-1')
  const group = main().parentElement!
  expect(group).toHaveClass('ml-auto', 'max-md:w-full')
  expect(group).toContainElement(screen.getByRole('button', { name: 'Cancelar' }))
})
