import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ list: vi.fn(), thumbs: vi.fn(), download: vi.fn() }))
vi.mock('./slicedClient', async (orig) => ({
  ...(await orig<typeof import('./slicedClient')>()),
  listSlicedFiles: h.list,
  thumbUrls: h.thumbs,
  downloadSlicedFile: h.download,
}))

import { clearPendingFiles, peekPendingFiles } from '../quote/pendingFiles'
import { SlicedError, type SlicedFile } from './slicedClient'
import { SlicedScreen } from './SlicedScreen'

const file = (id: string, name: string): SlicedFile => ({
  id, agentId: null, source: 'folder', fileName: `${name}.gcode`, projectName: name, storagePath: `u/${id}`, thumbPath: null,
  materials: [], hours: null, printerModel: null, warnings: [], sizeBytes: 1, createdAt: '2026-01-01T10:00:00Z',
})

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}
const renderScreen = () =>
  render(
    <MemoryRouter initialEntries={['/fatiados']}>
      <Where />
      <Routes>
        <Route path="/fatiados" element={<SlicedScreen />} />
        <Route path="/" element={<p>orçamento novo</p>} />
      </Routes>
    </MemoryRouter>,
  )
const create = () => screen.getByRole('button', { name: /^(Criar orçamento|Baixando|Tentar)/ })

beforeEach(() => {
  vi.clearAllMocks()
  clearPendingFiles()
  h.thumbs.mockResolvedValue(new Map())
  h.list.mockResolvedValue([file('a', 'Alfa'), file('b', 'Beta'), file('c', 'Gama')])
  h.download.mockImplementation(async (f: SlicedFile) => new File(['x'], `${f.projectName}.gcode`))
})

test('título, texto de apoio, lista e Atualizar', async () => {
  renderScreen()
  expect(screen.getByRole('heading', { level: 1, name: 'Fatiados recentes' })).toBeInTheDocument()
  expect(screen.getByText(/Marque um ou mais para orçar\./)).toBeInTheDocument()
  expect(screen.getByText('Carregando fatiados…')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Atualizar' })).toBeNull()
  await screen.findByRole('list', { name: 'Fatiados' })
  expect(screen.getByRole('button', { name: 'Atualizar' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Criar orçamento' })).toBeNull() // barra só com seleção
})

test('barra: 1 e 2 selecionados; Limpar devolve o foco à 1ª linha', async () => {
  renderScreen()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Alfa'))
  expect(screen.getByRole('status')).toHaveTextContent(/^1 selecionado$/)
  await userEvent.click(screen.getByText('Beta'))
  expect(screen.getByRole('status')).toHaveTextContent('2 selecionados · cada um vira um item')
  await userEvent.click(screen.getByRole('button', { name: 'Limpar' }))
  expect(screen.getByRole('checkbox', { name: 'Alfa' })).toHaveFocus()
  expect(screen.queryByRole('button', { name: 'Criar orçamento' })).toBeNull()
})

test('criar com 1 arquivo: baixa, guarda o arquivo e abre o orçamento novo', async () => {
  renderScreen()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Beta'))
  await userEvent.click(create())
  // findByText espera a navegação; toHaveTextContent('/') também casava com a rota de origem
  expect(await screen.findByText('orçamento novo')).toBeInTheDocument()
  expect(peekPendingFiles().map((f) => f.name)).toEqual(['Beta.gcode'])
})

test('criar com vários: arquivos na ordem da lista', async () => {
  renderScreen()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Gama'))
  await userEvent.click(screen.getByText('Alfa'))
  await userEvent.click(create())
  await screen.findByText('orçamento novo')
  expect(peekPendingFiles().map((f) => f.name)).toEqual(['Alfa.gcode', 'Gama.gcode'])
})

test('falha de download fica na tela; Continuar com 1 segue', async () => {
  h.download.mockImplementation(async (f: SlicedFile) => {
    if (f.id === 'b') throw new SlicedError('offline', 'x')
    return new File(['x'], `${f.projectName}.gcode`)
  })
  renderScreen()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Alfa'))
  await userEvent.click(screen.getByText('Beta'))
  await userEvent.click(create())
  expect(await screen.findByRole('alert')).toHaveTextContent('Não consegui baixar 1 de 2 arquivos. Confira a internet.')
  expect(screen.getByTestId('where')).toHaveTextContent('/fatiados')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar com 1' }))
  await screen.findByText('orçamento novo')
  expect(peekPendingFiles().map((f) => f.name)).toEqual(['Alfa.gcode'])
})

test('estados: vazio e erro', async () => {
  h.list.mockResolvedValue([])
  const { unmount } = renderScreen()
  expect(await screen.findByText(/Nenhum fatiado ainda\. Eles aparecem aqui sozinhos/)).toBeInTheDocument()
  unmount()
  h.list.mockRejectedValue(new SlicedError('unavailable', 'A nuvem não está disponível agora. Tente de novo em instantes.'))
  renderScreen()
  expect(await screen.findByRole('alert')).toHaveTextContent('A nuvem não está disponível agora.')
})

test('"Atualizar" fica desabilitado enquanto baixa', async () => {
  let release!: () => void
  h.download.mockImplementationOnce(() => new Promise<File>((res) => { release = () => res(new File(['x'], 'Alfa.gcode')) }))
  renderScreen()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Alfa'))
  await userEvent.click(create())
  expect(screen.getByRole('button', { name: 'Atualizar' })).toBeDisabled()
  release()
  await screen.findByText('orçamento novo')
})

test('barra: botões agrupados à direita (ml-auto) e o principal ocupa o resto no celular', async () => {
  renderScreen()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Alfa'))
  const group = create().parentElement!
  expect(group).toHaveClass('ml-auto', 'flex', 'flex-wrap', 'max-md:w-full')
  expect(group).toContainElement(screen.getByRole('button', { name: 'Limpar' }))
  expect(create()).toHaveClass('max-md:flex-1')
})
