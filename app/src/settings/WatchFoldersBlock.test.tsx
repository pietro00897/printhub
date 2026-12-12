import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { ActiveWatchFolder, Agent } from '../domain/types'
import { WatchFoldersBlock, type WatchDraft } from './WatchFoldersBlock'

const m = vi.hoisted(() => ({ save: vi.fn(async (_id: string, _f: unknown): Promise<void> => {}) }))
vi.mock('../agents/agentsClient', () => ({ saveWatchFolders: m.save }))

const NOW = Date.parse('2026-12-12T12:00:00Z')
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const act = (p: Partial<ActiveWatchFolder> = {}): ActiveWatchFolder => ({
  path: '%TEMP%\\orca-flashforge\\slice', resolvedPath: 'C:\\Users\\p\\AppData\\Local\\Temp\\orca-flashforge\\slice', source: 'flash-studio',
  recursive: false, extensions: ['.3mf'], status: 'ok', ...p,
})
const agent = (p: Partial<Agent> = {}): Agent => ({
  id: 'a1', name: 'Notebook', locationId: null, platform: 'win32', version: '1', capabilities: [], presets: {}, paused: false,
  lastSeen: ago(5000), createdAt: '', watchFolders: [{ path: '%TEMP%\\orca-flashforge\\slice', source: 'flash-studio', recursive: false }],
  watchFoldersActive: [act()], watchFoldersAppliedAt: ago(180_000), watchFoldersUpdatedAt: ago(200_000), ...p,
})

const onSaved = vi.fn()
function Harness({ a = agent(), online = true, initial = null }: { a?: Agent; online?: boolean; initial?: WatchDraft | null }) {
  const [draft, setDraft] = useState<WatchDraft | null>(initial)
  return <WatchFoldersBlock agent={a} online={online} now={NOW} draft={draft} onDraftChange={setDraft} onSaved={onSaved} />
}

beforeEach(() => {
  vi.clearAllMocks()
})

test('leitura vem das pastas ativas, com resolvedPath, extensões e status', () => {
  render(<Harness a={agent({ watchFoldersActive: [act(), act({ path: '%TEMP%\\orcaslicer_model', resolvedPath: null, source: 'orcaslicer', recursive: true, extensions: ['.gcode'], status: 'missing', message: 'A pasta não existe.' }), act({ path: '\\\\srv\\x', resolvedPath: null, source: 'folder', extensions: ['.3mf', '.gcode', '.gx'], status: 'error', message: 'Recusada: pasta de rede.' })] })} />)
  const list = screen.getByRole('list', { name: 'Pastas vigiadas por Notebook' })
  expect(within(list).getByText('Vigiando')).toBeInTheDocument()
  expect(within(list).getByText('Não encontrada')).toBeInTheDocument()
  expect(within(list).getByText('Recusada')).toBeInTheDocument()
  expect(within(list).getByText(/No notebook: C:\\Users\\p/)).toBeInTheDocument()
  expect(within(list).getByText('Procura .3mf · sem subpastas')).toBeInTheDocument()
  expect(within(list).getByText('Procura .gcode · com subpastas')).toBeInTheDocument()
  expect(within(list).getByText('Procura .3mf, .gcode e .gx · sem subpastas')).toBeInTheDocument()
  expect(within(list).getByText('Recusada: pasta de rede.')).toHaveClass('text-danger')
  expect(screen.getByRole('status')).toHaveTextContent('O agente aplicou estas pastas há 3 min.')
})

test('resumo recolhido e aberto sozinho só com problema ou pendência', async () => {
  const { unmount } = render(<Harness />)
  const summary = document.querySelector('summary')!
  expect(summary).toHaveAttribute('aria-label', 'Pastas dos fatiados, 1 pasta')
  expect(summary.closest('details')).not.toHaveAttribute('open')
  await userEvent.click(summary)
  expect(summary.closest('details')).toHaveAttribute('open')
  unmount()

  render(<Harness a={agent({ watchFoldersActive: [act(), act({ status: 'error', message: 'x' })] })} />)
  expect(document.querySelector('details')).toHaveAttribute('open')
  expect(document.querySelector('summary')).toHaveAttribute('aria-label', 'Pastas dos fatiados, 2 pastas · 1 recusada')
})

test('pendência abre sozinho e mostra aguardando', () => {
  render(<Harness a={agent({ watchFoldersUpdatedAt: ago(1000) })} />)
  expect(document.querySelector('details')).toHaveAttribute('open')
  expect(screen.getByRole('status')).toHaveTextContent('Salvo. O agente aplica em até 1 minuto.')
})

test('agente sem fatiados mostra só a linha', () => {
  render(<Harness a={agent({ platform: 'linux', watchFoldersActive: [], watchFoldersAppliedAt: null })} />)
  expect(screen.getByText('Este agente não procura fatiados.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Editar pastas' })).toBeNull()
})

test('sem informação do agente mostra o aviso e permite editar', () => {
  render(<Harness a={agent({ watchFolders: null, watchFoldersActive: [], watchFoldersAppliedAt: null, watchFoldersUpdatedAt: null })} />)
  expect(screen.getByText(/Atualize o agente no notebook/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Editar pastas' })).toBeInTheDocument()
})

test('editar abre o formulário com foco no primeiro campo; cancelar descarta e volta o foco', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  const input = screen.getByLabelText('Caminho da pasta 1')
  expect(input).toHaveValue('%TEMP%\\orca-flashforge\\slice')
  expect(input).toHaveFocus()
  expect(screen.getByLabelText('Tipo da pasta 1')).toHaveValue('flash-studio')
  await userEvent.type(input, 'X')
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(m.save).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Editar pastas' })).toHaveFocus()
})

test('adicionar foca o campo novo, remover e salvar grava a lista sem expandir variáveis', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar pasta' }))
  const second = screen.getByLabelText('Caminho da pasta 2')
  expect(second).toHaveFocus()
  await userEvent.type(second, ' %USERPROFILE%\\Downloads ')
  await userEvent.selectOptions(screen.getByLabelText('Tipo da pasta 2'), 'orcaslicer')
  expect(screen.getAllByText('Procura .gcode').length).toBe(1)
  await userEvent.click(screen.getAllByRole('checkbox', { name: 'Incluir subpastas' })[1])
  await userEvent.click(screen.getByRole('button', { name: 'Remover pasta 1' }))
  expect(screen.getByLabelText('Caminho da pasta 1')).toHaveValue(' %USERPROFILE%\\Downloads ')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar pasta' }))
  await userEvent.type(screen.getByLabelText('Caminho da pasta 2'), 'D:\\Fatiados')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(m.save).toHaveBeenCalledWith('a1', [
    { path: '%USERPROFILE%\\Downloads', source: 'orcaslicer', recursive: true },
    { path: 'D:\\Fatiados', source: 'folder', recursive: false },
  ])
  expect(onSaved).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Editar pastas' })).toBeInTheDocument()
  expect(screen.getByRole('heading', { name: 'Pastas dos fatiados' })).toHaveFocus()
})

test('Restaurar padrão + salvar sem mexer grava null; editar depois grava a lista', async () => {
  render(<Harness a={agent({ watchFolders: [{ path: 'C:\\X', source: 'folder', recursive: false }] })} />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Restaurar padrão' }))
  expect(screen.getByText('Vai usar as pastas padrão do agente. Salve para aplicar.')).toBeInTheDocument()
  expect(screen.getByLabelText('Caminho da pasta 2')).toHaveValue('%TEMP%\\orcaslicer_model')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(m.save).toHaveBeenLastCalledWith('a1', null)

  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Restaurar padrão' }))
  await userEvent.type(screen.getByLabelText('Caminho da pasta 1'), 'z')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(m.save.mock.calls.at(-1)?.[1]).toHaveLength(2)
})

test('erros por campo, aria-invalid, foco no primeiro inválido e nada é salvo', async () => {
  render(<Harness a={agent({ watchFolders: [{ path: 'C:\\A', source: 'folder', recursive: false }] })} />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar pasta' }))
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar pasta' }))
  await userEvent.type(screen.getByLabelText('Caminho da pasta 2'), 'c:/a/')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(m.save).not.toHaveBeenCalled()
  const p2 = screen.getByLabelText('Caminho da pasta 2')
  expect(p2).toHaveAttribute('aria-invalid', 'true')
  expect(p2).toHaveAccessibleDescription('Esta pasta já está na lista.')
  expect(screen.getByLabelText('Caminho da pasta 3')).toHaveAccessibleDescription('Informe o caminho da pasta.')
  expect(p2).toHaveFocus()
  expect(screen.getByRole('alert')).toHaveTextContent('Corrija 2 pastas antes de salvar.')
})

test.each([
  ['Docs\\x', 'Use o caminho completo, como C:\\Pasta ou %TEMP%\\pasta.'],
  ['\\\\srv\\x', 'Pasta de rede não é aceita. Use uma pasta do próprio notebook.'],
  ['C:\\a\\..\\b', 'Não use .. no caminho. Escreva o caminho completo da pasta.'],
])('mensagem de %s ao sair do campo', async (path, msg) => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  const input = screen.getByLabelText('Caminho da pasta 1')
  await userEvent.clear(input)
  await userEvent.type(input, path)
  await userEvent.tab()
  expect(screen.getByText(msg)).toBeInTheDocument()
})

test('20 pastas desabilita Adicionar e explica', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ path: `C:\\P${i}`, source: 'folder' as const, recursive: false }))
  render(<Harness a={agent({ watchFolders: many })} />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  const add = screen.getByRole('button', { name: 'Adicionar pasta' })
  expect(add).toBeDisabled()
  expect(add).toHaveAccessibleDescription('Limite de 20 pastas.')
})

test('lista vazia mostra o aviso e salva []', async () => {
  render(<Harness a={agent({ watchFolders: [{ path: 'C:\\A', source: 'folder', recursive: false }] })} />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Remover pasta 1' }))
  expect(screen.getByText('Sem pastas, o agente não procura fatiados neste notebook.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Adicionar pasta' })).toHaveFocus()
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(m.save).toHaveBeenCalledWith('a1', [])
})

test('salvando desabilita e erro mantém o rascunho', async () => {
  let reject: (e: Error) => void = () => {}
  m.save.mockImplementationOnce(() => new Promise<void>((_, r) => { reject = r }))
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.type(screen.getByLabelText('Caminho da pasta 1'), 'z')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(screen.getByRole('button', { name: 'Salvando…' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
  expect(document.querySelector('[aria-busy="true"]')).not.toBeNull()
  reject(new Error('negado'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar as pastas: negado. Tente de novo.')
  expect(screen.getByLabelText('Caminho da pasta 1')).toHaveValue('%TEMP%\\orca-flashforge\\slice' + 'z')
  expect(onSaved).not.toHaveBeenCalled()
})

test('blur indo para um botão do bloco não mostra o erro; Salvar no 1º clique valida e foca', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  const input = screen.getByLabelText('Caminho da pasta 1')
  await userEvent.clear(input)
  fireEvent.blur(input, { relatedTarget: screen.getByRole('button', { name: 'Salvar pastas' }) })
  expect(screen.queryByText('Informe o caminho da pasta.')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Corrija 1 pasta antes de salvar.')
  expect(input).toHaveFocus()
  expect(m.save).not.toHaveBeenCalled()
})

test('blur indo para outro lugar mostra o erro', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  const input = screen.getByLabelText('Caminho da pasta 1')
  await userEvent.clear(input)
  fireEvent.blur(input, { relatedTarget: null })
  expect(screen.getByText('Informe o caminho da pasta.')).toBeInTheDocument()
})

test('Adicionar pasta no 1º clique cria a linha mesmo com o campo em erro', async () => {
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  const input = screen.getByLabelText('Caminho da pasta 1')
  await userEvent.clear(input)
  fireEvent.blur(input, { relatedTarget: screen.getByRole('button', { name: 'Adicionar pasta' }) })
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar pasta' }))
  expect(screen.getByLabelText('Caminho da pasta 2')).toBeInTheDocument()
  expect(screen.getByText('Informe o caminho da pasta.')).toBeInTheDocument()
})

test('título só no summary e resumo visível só com a contagem', () => {
  render(<Harness a={agent({ watchFoldersActive: [act(), act({ status: 'error', message: 'x' })] })} />)
  expect(screen.getAllByRole('heading', { name: 'Pastas dos fatiados' })).toHaveLength(1)
  const summary = document.querySelector('summary')!
  expect(summary).toHaveTextContent('2 pastas')
  expect(summary.textContent).not.toMatch(/·/)
  expect(within(summary).getByText('1 recusada')).toBeInTheDocument()
  expect(summary).toHaveAttribute('aria-label', 'Pastas dos fatiados, 2 pastas · 1 recusada')
})

test('erro ao salvar devolve o foco para Salvar pastas', async () => {
  m.save.mockRejectedValueOnce(new Error('negado'))
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  await screen.findByRole('alert')
  expect(screen.getByRole('button', { name: 'Salvar pastas' })).toHaveFocus()
})

test.each([
  'column "watch_folders" of relation "agents" does not exist',
  'Could not find the \'watch_folders\' column of \'agents\' in the schema cache',
])('migration pendente vira mensagem em pt-BR: %s', async (raw) => {
  m.save.mockRejectedValueOnce(new Error(raw))
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('A nuvem ainda não tem as pastas vigiadas. Tente de novo depois da atualização.')
  expect(alert).not.toHaveTextContent(/schema cache|does not exist/)
})

test('código PGRST204 também', async () => {
  m.save.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'PGRST204' }))
  render(<Harness />)
  await userEvent.click(screen.getByRole('button', { name: 'Editar pastas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Salvar pastas' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('A nuvem ainda não tem as pastas vigiadas.')
})
