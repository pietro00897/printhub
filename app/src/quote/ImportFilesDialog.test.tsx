import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'

const sliced = vi.hoisted(() => ({ list: vi.fn(), thumbs: vi.fn(), download: vi.fn() }))
vi.mock('../sliced/slicedClient', async (orig) => ({
  ...(await orig<typeof import('../sliced/slicedClient')>()),
  listSlicedFiles: sliced.list,
  thumbUrls: sliced.thumbs,
  downloadSlicedFile: sliced.download,
}))
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { QuoteContext } from './form'
import { ImportFilesDialog } from './ImportFilesDialog'
import { gcodeFile, tetraFile } from './testFixtures'
import { TEST_PRINTERS } from '../test/fixtures'

const abs = { ...SEED_FILAMENTS[0], id: 'abs', type: 'ABS', colorName: 'Branco' }
const ctx: QuoteContext = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: [...SEED_FILAMENTS, abs], settings: SEED_SETTINGS }
const three = () => [gcodeFile(), tetraFile(), new File(['lixo'], 'ruim.gcode')]

function setup(files = three()) {
  const onAdd = vi.fn()
  const onCancel = vi.fn()
  render(<ImportFilesDialog files={files} ctx={ctx} defaultName="Kit" onAdd={onAdd} onCancel={onCancel} />)
  return { onAdd, onCancel }
}
const add = () => screen.getByRole('button', { name: 'Adicionar ao orçamento' })

test('3 arquivos mostram 3 linhas: exato, estimado e erro', async () => {
  setup()
  await screen.findByText(/arquivos lidos/)
  const list = screen.getByRole('list', { name: 'Arquivos' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(3)
  expect(within(list).getAllByText('estimado')).toHaveLength(1)
  expect(within(list).getByText('50 g · 2h00')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('3 arquivos lidos: 1 estimado, 1 com erro. O com erro não entra.')
})

test('Adicionar fica desativado enquanto lê e depois ativa', async () => {
  setup()
  expect(add()).toBeDisabled()
  expect(screen.getAllByText('Lendo…').length).toBeGreaterThan(0)
  expect(screen.getByRole('status')).toHaveTextContent('Lendo 0 de 3…')
  await screen.findByText(/arquivos lidos/)
  expect(add()).toBeEnabled()
})

test('abre com o foco no título da janela', () => {
  setup()
  expect(screen.getByRole('heading', { name: 'Importar arquivos' })).toHaveFocus()
})

test('só com erro, Adicionar fica desativado e explica no resumo', async () => {
  setup([new File(['lixo'], 'ruim.gcode')])
  await screen.findByText('Não consegui ler este arquivo.')
  expect(add()).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('Nenhum arquivo pode entrar no orçamento.')
  expect(add()).toHaveAccessibleDescription(/Nenhum arquivo pode entrar/)
})

test('tipo não aceito vira linha de erro', async () => {
  setup([new File(['x'], 'nota.txt'), tetraFile()])
  expect(await screen.findByText('Este tipo de arquivo não é aceito.')).toBeInTheDocument()
})

test('alternar o modo mostra o Nome do item com a descrição como padrão', async () => {
  setup()
  await screen.findByText(/arquivos lidos/)
  expect(screen.queryByLabelText('Nome do item')).toBeNull()
  await userEvent.click(screen.getByRole('radio', { name: 'Um item só' }))
  expect(screen.getByLabelText('Nome do item')).toHaveValue('Kit')
  expect(screen.getByRole('radio', { name: 'Um item só' })).toHaveAccessibleDescription('As peças viram um kit, com peso e tempo somados.')
})

test('uma linha só esconde o modo', async () => {
  setup([tetraFile()])
  await screen.findByText('estimado')
  expect(screen.queryByRole('radio', { name: /Itens separados/ })).toBeNull()
  expect(screen.getByText('1 arquivo')).toBeInTheDocument()
})

test('trocar o filamento de uma linha estimada recalcula o peso', async () => {
  setup()
  await screen.findByText('estimado')
  expect(screen.getByText('83 g · 5h32')).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Filamento de tetra.stl'), 'abs')
  expect(screen.getByText('69 g · 4h36')).toBeInTheDocument()
})

test('remover uma linha leva o foco ao vizinho; sem linhas aparece o estado vazio', async () => {
  setup([gcodeFile(), tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Remover peca.gcode da lista' }))
  expect(screen.getAllByRole('listitem')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Remover tetra.stl da lista' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Remover tetra.stl da lista' }))
  expect(screen.getByText('Nenhum arquivo na lista.')).toBeInTheDocument()
  expect(screen.getByLabelText('Escolher arquivos')).toHaveFocus()
  expect(add()).toBeDisabled()
})

test('editar nome e quantidade vai para onAdd; erro não entra', async () => {
  const { onAdd } = setup()
  await screen.findByText(/arquivos lidos/)
  const nome = screen.getByLabelText('Nome de peca.gcode')
  await userEvent.clear(nome)
  await userEvent.type(nome, 'Vaso')
  const qtd = screen.getByLabelText('Quantidade de peca.gcode')
  await userEvent.clear(qtd)
  await userEvent.type(qtd, '3')
  await userEvent.click(add())
  const [rows, mode] = onAdd.mock.calls[0]
  expect(mode).toBe('separate')
  expect(rows.map((r: { name: string; quantity: number; kind: string }) => [r.name, r.quantity, r.kind])).toEqual([
    ['Vaso', 3, 'sliced'],
    ['tetra', 1, 'model'],
    ['ruim', 1, 'error'],
  ])
})

test('Cancelar, Fechar e Esc chamam onCancel', async () => {
  const { onCancel } = setup([tetraFile()])
  await screen.findByText('estimado')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Fechar' }))
  await userEvent.keyboard('{Escape}')
  expect(onCancel).toHaveBeenCalledTimes(3)
})

test('motivo do bloqueio aparece uma vez acima da lista e os botões apontam para ele', async () => {
  render(
    <ImportFilesDialog
      files={[tetraFile('a.stl'), tetraFile('b.stl')]}
      ctx={ctx}
      defaultName=""
      onAdd={vi.fn()}
      onCancel={vi.fn()}
      sliceBlocker="Nenhum agente com Orca-Flashforge visto nas últimas 24 h"
      rowAction={(_r, _c, id) => <button type="button" disabled aria-describedby={id}>Fatiar</button>}
    />,
  )
  await screen.findAllByText('estimado')
  const texts = screen.getAllByText('Fatiar no agente indisponível: nenhum agente com Orca-Flashforge visto nas últimas 24 h.')
  expect(texts).toHaveLength(1)
  expect(screen.getAllByRole('button', { name: 'Fatiar' })[0]).toHaveAccessibleDescription(/indisponível/)
})

test('filamento do arquivo fatiado que não casou é avisado e ligado ao select', async () => {
  const none = { ...ctx, filaments: ctx.filaments.map((f) => ({ ...f, archived: true })) }
  render(<ImportFilesDialog files={[gcodeFile()]} ctx={none} defaultName="" onAdd={vi.fn()} onCancel={vi.fn()} />)
  await screen.findByText('Filamento do arquivo não encontrado — confira.')
  expect(screen.getByLabelText(/Filamento de/)).toHaveAccessibleDescription('Filamento do arquivo não encontrado — confira.')
})

test('aviso de perfis: a frase tem um ponto só, mantém a caixa do nome e mostra o link', async () => {
  render(
    <ImportFilesDialog
      files={[tetraFile('a.stl')]}
      ctx={ctx}
      defaultName=""
      onAdd={vi.fn()}
      onCancel={vi.fn()}
      sliceBlocker="A Ender 3 está sem perfis de fatiamento"
      sliceBlockerLink={{ label: 'Escolher em Config', href: '#/config?impressora=p1', ariaLabel: 'Escolher perfis da Ender 3 em Config (abre em nova aba)' }}
      rowAction={(_r, _c, id) => <button type="button" disabled aria-describedby={id}>Fatiar</button>}
    />,
  )
  await screen.findAllByText('estimado')
  expect(screen.getByText('Fatiar no agente indisponível: a Ender 3 está sem perfis de fatiamento.', { exact: false }).textContent).toMatch(/^Fatiar no agente indisponível: a Ender 3 está sem perfis de fatiamento\. Escolher em Config/)
  expect(screen.getByRole('link', { name: 'Escolher perfis da Ender 3 em Config (abre em nova aba)' })).toHaveAttribute('target', '_blank')
})

// ---- FT5: "Escolher dos recentes" como vista interna do diálogo ----
const recent = (id: string, name: string) => ({
  id, agentId: null, source: 'folder', fileName: `${name}.gcode`, projectName: name, storagePath: `u/${id}`, thumbPath: null,
  materials: [], hours: null, printerModel: null, warnings: [], sizeBytes: 1, createdAt: '2026-01-01T10:00:00Z',
})
beforeEach(() => {
  sliced.list.mockReset().mockResolvedValue([recent('r1', 'Recente um'), recent('r2', 'Recente dois')])
  sliced.thumbs.mockReset().mockResolvedValue(new Map())
  sliced.download.mockReset().mockImplementation(async (f: { projectName: string }) => gcodeFile(`${f.projectName}.gcode`))
})

test('"+ Adicionar dos recentes" troca o corpo (sem 2º diálogo) e Voltar retorna à lista', async () => {
  setup([gcodeFile()])
  await screen.findByText(/lido/)
  await userEvent.click(screen.getByRole('button', { name: '+ Adicionar dos recentes' }))
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(screen.getByRole('heading', { name: 'Escolher dos recentes' })).toHaveFocus()
  expect(screen.queryByRole('list', { name: 'Arquivos' })).toBeNull()
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
  expect(screen.getByRole('list', { name: 'Arquivos' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Importar arquivos' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '+ Adicionar dos recentes' })).toHaveFocus()
})

test('Esc na vista de recentes fecha só a vista, não o diálogo', async () => {
  const { onCancel } = setup([gcodeFile()])
  await screen.findByText(/lido/)
  await userEvent.click(screen.getByRole('button', { name: '+ Adicionar dos recentes' }))
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.keyboard('{Escape}')
  expect(onCancel).not.toHaveBeenCalled()
  expect(screen.getByRole('list', { name: 'Arquivos' })).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(onCancel).toHaveBeenCalledOnce()
})

test('vários recentes escolhidos viram várias linhas no fim da lista, lidas como as outras', async () => {
  setup([gcodeFile()])
  await screen.findByText(/lido/)
  await userEvent.click(screen.getByRole('button', { name: '+ Adicionar dos recentes' }))
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Recente um'))
  await userEvent.click(screen.getByText('Recente dois'))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar 2 arquivos' }))
  const list = await screen.findByRole('list', { name: 'Arquivos' })
  await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(3))
  expect(screen.getByText('3 arquivos')).toBeInTheDocument()
  expect(within(list).getAllByRole('textbox').map((i) => (i as HTMLInputElement).getAttribute('aria-label')).filter((n) => n?.startsWith('Nome de')).slice(1)).toEqual(['Nome de Recente um.gcode', 'Nome de Recente dois.gcode'])
  await waitFor(() => expect(add()).toBeEnabled())
})

test('lista vazia: "Escolher dos recentes" ao lado de "Escolher arquivos"', async () => {
  setup([])
  await userEvent.click(screen.getByRole('button', { name: 'Escolher dos recentes' }))
  await screen.findByRole('list', { name: 'Fatiados' })
  await userEvent.click(screen.getByText('Recente um'))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar este arquivo' }))
  const list = await screen.findByRole('list', { name: 'Arquivos' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(1)
})
