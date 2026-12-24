import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SETTINGS_ID } from '../db/seeds'
import type { Agent } from '../domain/types'
import { SettingsScreen } from './SettingsScreen'
import { seedTestData } from '../test/fixtures'

const agentsMock = vi.hoisted(() => ({ agents: [] as Agent[] }))
vi.mock('../agents/useAgents', () => ({
  useAgents: () => ({ agents: agentsMock.agents, loading: false, error: null, online: true, refresh: async () => {} }),
}))

beforeEach(async () => {
  agentsMock.agents = []
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('salva a tarifa de energia', async () => {
  render(<SettingsScreen />)
  const tarifa = await screen.findByLabelText('Tarifa de energia (R$/kWh)')
  await userEvent.clear(tarifa)
  await userEvent.type(tarifa, '1,10')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(110))
})

test('lista impressoras e canais iniciais e chama sair', async () => {
  const onLogout = vi.fn()
  render(<SettingsScreen onLogout={onLogout} />)
  expect(await screen.findByDisplayValue('Flashforge AD5X')).toBeInTheDocument()
  expect(await screen.findByDisplayValue('Mercado Livre (Clássico)')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Sair' }))
  // Sair agora sincroniza e confere o que falta enviar antes de chamar onLogout
  await waitFor(() => expect(onLogout).toHaveBeenCalled())
})

test('mostra o título da página', async () => {
  render(<SettingsScreen />)
  expect(await screen.findByRole('heading', { level: 1, name: 'Configurações' })).toBeInTheDocument()
})

test('Enter no campo de dinheiro salva o valor digitado', async () => {
  render(<SettingsScreen />)
  const tarifa = await screen.findByLabelText('Tarifa de energia (R$/kWh)')
  await userEvent.clear(tarifa)
  await userEvent.type(tarifa, '1,10{Enter}')
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(110))
})

const orcaAgent: Agent = {
  id: 'a1', name: 'PC Casa A', locationId: null, platform: 'win32', version: '1', capabilities: ['slice:orca'],
  presets: { orca: { machine: ['Neptune 4 Pro 0.4'], process: ['0.20mm Standard'], filament: ['PLA Genérico'] } },
  paused: false, lastSeen: null, createdAt: '',
}

test('impressora mostra o fatiador padrão pelo nome', async () => {
  render(<SettingsScreen />)
  const ad5x = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  expect(within(ad5x).getByLabelText('Fatiador')).toHaveValue('orca-flashforge')
  const neptune = screen.getByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
  expect(within(neptune).getByLabelText('Fatiador')).toHaveValue('orca')
})

test('perfis padrão: texto livre sem agentes', async () => {
  render(<SettingsScreen />)
  const neptune = await screen.findByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
  await userEvent.type(within(neptune).getByLabelText('Perfil de máquina'), 'Meu perfil')
  await userEvent.click(within(neptune).getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect((await repo.printers.get('seed-printer-n4pro'))?.slicePresets?.machine).toBe('Meu perfil'))
})

test('perfis padrão: opções vêm dos agentes para o fatiador e o salvo é persistido', async () => {
  agentsMock.agents = [orcaAgent]
  render(<SettingsScreen />)
  const neptune = await screen.findByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
  await userEvent.selectOptions(within(neptune).getByLabelText('Perfil de processo'), '0.20mm Standard')
  await userEvent.click(within(neptune).getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => {
    const saved = await repo.printers.get('seed-printer-n4pro')
    expect(saved?.slicePresets?.process).toBe('0.20mm Standard')
    expect(saved?.slicer).toBe('orca')
  })
  const ad5x = screen.getByRole('form', { name: 'Impressora Flashforge AD5X' })
  expect(within(ad5x).getByLabelText('Perfil de processo').tagName).toBe('INPUT')
})

test('salva as opções de IA da impressora', async () => {
  render(<SettingsScreen />)
  const form = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  const toggle = within(form).getByLabelText('IA de falhas')
  expect(toggle).toBeChecked()
  await userEvent.click(toggle)
  await userEvent.selectOptions(within(form).getByLabelText('Sensibilidade da IA'), 'alta')
  const min = within(form).getByLabelText('Pausar sozinho após (min)')
  await userEvent.clear(min)
  await userEvent.type(min, '0')
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => {
    const p = (await repo.printers.list()).find((x) => x.name === 'Flashforge AD5X')
    expect(p?.ai).toEqual({ enabled: false, sensitivity: 'alta', autoPauseMin: 0 })
  })
})

test('perfil sem autorização explícita começa em só avisar; prazo positivo é opt-in', async () => {
  render(<SettingsScreen />)
  const form = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  const min = within(form).getByLabelText('Pausar sozinho após (min)')
  expect(min).toHaveValue('0')
  await userEvent.clear(min)
  await userEvent.type(min, '5')
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => {
    const p = (await repo.printers.list()).find((x) => x.name === 'Flashforge AD5X')
    expect(p?.ai).toEqual({ enabled: true, sensitivity: 'media', autoPauseMin: 5 })
  })
})

test('perfil com pausa explicitamente configurada preserva o prazo existente', async () => {
  const p = (await repo.printers.list()).find((x) => x.name === 'Flashforge AD5X')!
  await repo.printers.save({ ...p, ai: { enabled: true, sensitivity: 'media', autoPauseMin: 5 } })
  render(<SettingsScreen />)
  const form = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  expect(within(form).getByLabelText('Pausar sozinho após (min)')).toHaveValue('5')
})

test('mostra a seção Notificações', async () => {
  render(<SettingsScreen />)
  expect(await screen.findByRole('heading', { name: 'Notificações' })).toBeInTheDocument()
})

test('escolher o estilo do PDF grava pdfStyle nas settings', async () => {
  render(<SettingsScreen />)
  await userEvent.click(await screen.findByRole('button', { name: /Vitrine/ }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.pdfStyle).toBe('vitrine'))
  expect(screen.getByRole('button', { name: /Vitrine/ })).toHaveAttribute('aria-pressed', 'true')
})

test('preenchimento da estimativa: padrão 40, ajuda, erro fora de 5 a 100 e salva', async () => {
  render(<SettingsScreen />)
  const campo = await screen.findByLabelText('Preenchimento efetivo da estimativa (%)')
  expect(campo).toHaveValue('40')
  expect(campo).toHaveAccessibleDescription('Inclui paredes e preenchimento. Calibre comparando com peças que você já fatiou.')
  await userEvent.clear(campo)
  await userEvent.type(campo, '3')
  expect(campo).toHaveAttribute('aria-invalid', 'true')
  expect(campo).toHaveAccessibleDescription('Use um número de 5 a 100.')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  expect((await repo.settings.get(SETTINGS_ID))?.estimateFillPercent).toBeUndefined()
  expect(campo).toHaveFocus()
  await userEvent.clear(campo)
  await userEvent.type(campo, '55')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.estimateFillPercent).toBe(55))
})

test('velocidade média da impressora: padrão 15, erro com 0 e salva', async () => {
  render(<SettingsScreen />)
  const form = await screen.findByRole('form', { name: 'Impressora Flashforge AD5X' })
  const campo = within(form).getByLabelText('Velocidade média (g/h)')
  expect(campo).toHaveValue('15')
  expect(campo).toHaveAccessibleDescription('Quantos gramas ela imprime por hora, em média. Serve para estimar o tempo de .stl e .obj.')
  await userEvent.clear(campo)
  await userEvent.type(campo, '0')
  expect(campo).toHaveAccessibleDescription('Use um número de 1 a 200.')
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  expect((await repo.printers.list()).find((p) => p.id === 'seed-printer-ad5x')?.gramsPerHour).toBeUndefined()
  await userEvent.clear(campo)
  await userEvent.type(campo, '22')
  await userEvent.click(within(form).getByRole('button', { name: 'Salvar' }))
  await waitFor(async () => expect((await repo.printers.list()).find((p) => p.id === 'seed-printer-ad5x')?.gramsPerHour).toBe(22))
})

test('com ?impressora=id na rota, foca o perfil de máquina vazio daquela impressora', async () => {
  window.location.hash = '#/config?impressora=seed-printer-n4pro'
  try {
    render(<SettingsScreen />)
    const neptune = await screen.findByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
    await waitFor(() => expect(within(neptune).getByLabelText('Perfil de máquina')).toHaveFocus())
  } finally {
    window.location.hash = ''
  }
})

test('com ?impressora=id e máquina já escolhida, foca o perfil de processo', async () => {
  await repo.printers.save({ ...(await repo.printers.get('seed-printer-n4pro'))!, slicePresets: { machine: 'M' } })
  window.location.hash = '#/config?impressora=seed-printer-n4pro'
  try {
    render(<SettingsScreen />)
    const neptune = await screen.findByRole('form', { name: 'Impressora Elegoo Neptune 4 Pro' })
    await waitFor(() => expect(within(neptune).getByLabelText('Perfil de processo')).toHaveFocus())
  } finally {
    window.location.hash = ''
  }
})

test('Custos e Orçamento em PDF são seções irmãs, cada uma com o próprio botão', async () => {
  render(<SettingsScreen />)
  const pdfH2 = await screen.findByRole('heading', { level: 2, name: 'Orçamento em PDF' })
  const pdf = pdfH2.closest('section')!
  expect(within(pdf).getByLabelText('Nome no orçamento')).toBeInTheDocument()
  expect(within(pdf).getByLabelText('Contato no orçamento')).toBeInTheDocument()
  expect(within(pdf).getByRole('button', { name: 'Salvar nome e contato' })).toBeInTheDocument()
  expect(within(pdf).getByRole('heading', { level: 3, name: 'Estilo do PDF' })).toBeInTheDocument()
  const custos = screen.getByRole('heading', { level: 2, name: 'Custos' }).closest('section')!
  expect(custos).not.toBe(pdf)
  expect(custos.compareDocumentPosition(pdf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  const salvar = within(custos).getByRole('button', { name: 'Salvar custos' })
  expect(salvar.closest('form')).toContainElement(within(custos).getByLabelText('Tarifa de energia (R$/kWh)'))
  expect(within(custos).queryByLabelText('Nome no orçamento')).toBeNull()
  expect(within(pdf).queryByRole('button', { name: 'Salvar custos' })).toBeNull()
})

test('escolher estilo não grava campos de custo não salvos', async () => {
  render(<SettingsScreen />)
  const tarifa = await screen.findByLabelText('Tarifa de energia (R$/kWh)')
  const antes = (await repo.settings.get(SETTINGS_ID))!.energyCentsPerKwh
  await userEvent.clear(tarifa)
  await userEvent.type(tarifa, '7,77')
  await userEvent.click(screen.getByRole('button', { name: /Vitrine/ }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.pdfStyle).toBe('vitrine'))
  expect((await repo.settings.get(SETTINGS_ID))?.energyCentsPerKwh).toBe(antes)
  expect(await screen.findByText('Estilo salvo.')).toBeInTheDocument()
})

test('mudar o estilo e depois salvar custos mantém os dois', async () => {
  render(<SettingsScreen />)
  await userEvent.click(await screen.findByRole('button', { name: /Vitrine/ }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.pdfStyle).toBe('vitrine'))
  const margem = screen.getByLabelText('Margem padrão (%)')
  await userEvent.clear(margem)
  await userEvent.type(margem, '45')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => {
    const s = await repo.settings.get(SETTINGS_ID)
    expect(s?.marginPct).toBe(45)
    expect(s?.pdfStyle).toBe('vitrine')
  })
  expect(await screen.findByText('Custos salvos.')).toBeInTheDocument()
})

test('cada botão grava só os próprios campos', async () => {
  render(<SettingsScreen />)
  const nome = await screen.findByLabelText('Nome no orçamento')
  const margem = screen.getByLabelText('Margem padrão (%)')
  const antes = (await repo.settings.get(SETTINGS_ID))!
  await userEvent.clear(margem)
  await userEvent.type(margem, '33')
  await userEvent.clear(nome)
  await userEvent.type(nome, 'Loja Nova')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.marginPct).toBe(33))
  expect((await repo.settings.get(SETTINGS_ID))?.headerName).toBe(antes.headerName)
  await userEvent.clear(margem)
  await userEvent.type(margem, '50')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar nome e contato' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.headerName).toBe('Loja Nova'))
  expect((await repo.settings.get(SETTINGS_ID))?.marginPct).toBe(33)
  expect(await screen.findByText('Nome e contato salvos.')).toBeInTheDocument()
})

test('o aviso de salvo some ao editar um campo do próprio form', async () => {
  render(<SettingsScreen />)
  const margem = await screen.findByLabelText('Margem padrão (%)')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  expect(await screen.findByText('Custos salvos.')).toBeInTheDocument()
  await userEvent.type(margem, '1')
  expect(screen.queryByText('Custos salvos.')).toBeNull()
  const nome = screen.getByLabelText('Nome no orçamento')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar nome e contato' }))
  expect(await screen.findByText('Nome e contato salvos.')).toBeInTheDocument()
  await userEvent.type(nome, 'x')
  expect(screen.queryByText('Nome e contato salvos.')).toBeNull()
})

test('o grupo das miniaturas tem o nome Estilo do PDF', async () => {
  render(<SettingsScreen />)
  expect(await screen.findByRole('group', { name: 'Estilo do PDF' })).toBeInTheDocument()
})

test('campo de custo apagado não salva nem diz "Custos salvos."', async () => {
  render(<SettingsScreen />)
  const margem = await screen.findByLabelText('Margem padrão (%)')
  const before = (await repo.settings.get(SETTINGS_ID))?.marginPct
  await userEvent.clear(margem)
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  expect(margem).toHaveAttribute('aria-invalid', 'true')
  expect(margem).toHaveAccessibleDescription('Preencha este campo.')
  expect(margem).toHaveFocus()
  expect(screen.queryByText('Custos salvos.')).toBeNull()
  expect((await repo.settings.get(SETTINGS_ID))?.marginPct).toBe(before)
})

test('apagar um campo depois de salvar tira o "Custos salvos."', async () => {
  render(<SettingsScreen />)
  await userEvent.click(await screen.findByRole('button', { name: 'Salvar custos' }))
  expect(await screen.findByText('Custos salvos.')).toBeInTheDocument()
  await userEvent.clear(screen.getByLabelText('Taxa de falha (%)'))
  expect(screen.queryByText('Custos salvos.')).toBeNull()
})

test('validade do orçamento não aceita 0 dias e taxa de falha negativa não salva calada', async () => {
  render(<SettingsScreen />)
  const validade = await screen.findByLabelText('Validade do orçamento (dias)')
  await userEvent.clear(validade)
  await userEvent.type(validade, '0')
  expect(validade).toHaveAccessibleDescription('Use um valor a partir de 1.')
  const falha = screen.getByLabelText('Taxa de falha (%)')
  await userEvent.clear(falha)
  await userEvent.type(falha, '-5')
  const before = (await repo.settings.get(SETTINGS_ID))?.failureRatePct
  // indo direto para Salvar com valor fora da faixa: o erro fica à vista e nada é salvo
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  expect(falha).toHaveValue('-5')
  expect(falha).toHaveFocus()
  expect((await repo.settings.get(SETTINGS_ID))?.failureRatePct).toBe(before)
  // saindo do campo de outro jeito, ele encosta no limite e aí salva
  await userEvent.tab()
  expect(falha).toHaveValue('0')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => {
    const s = await repo.settings.get(SETTINGS_ID)
    expect(s?.quoteValidityDays).toBe(1)
    expect(s?.failureRatePct).toBe(0)
  })
  expect(validade).toHaveValue('1')
})
