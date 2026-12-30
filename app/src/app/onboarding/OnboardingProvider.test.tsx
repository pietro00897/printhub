import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { LAST_QUOTE_DEFAULTS_KEY } from '../../quote/lastDefaults'
import { PrintHubDB } from '../../db/db'
import { repos } from '../../db/repo'
import { SETTINGS_ID, ensureSeeds } from '../../db/seeds'
import { AgentModeProvider } from '../agentMode'
import { FIRST_SYNC_KEY } from '../firstSync'
import { OnboardingProvider } from './OnboardingProvider'
import { useOnboarding } from './onboardingContext'

let db: PrintHubDB
beforeEach(async () => {
  localStorage.clear()
  db = new PrintHubDB(`test-${crypto.randomUUID()}`)
  await ensureSeeds(db)
})

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

function Redo() {
  const { start } = useOnboarding()
  return <button type="button" onClick={start}>Refazer</button>
}

function renderApp(start = '/config') {
  return render(
    <MemoryRouter initialEntries={[start]}>
      <AgentModeProvider userId="u1" load={async () => []}>
        <OnboardingProvider db={db}>
          <Routes><Route path="*" element={<><Where /><Redo /></>} /></Routes>
        </OnboardingProvider>
      </AgentModeProvider>
    </MemoryRouter>,
  )
}

const pick = async (query: string, name: RegExp) => {
  await userEvent.type(screen.getByLabelText('Buscar impressora'), query)
  await userEvent.click(screen.getByRole('radio', { name }))
}

test('conta nova: abre sozinha depois da 1ª sincronização, começa pela impressora e "Pular" marca como visto', async () => {
  renderApp()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  const dialog = await screen.findByRole('dialog', { name: 'Qual a sua impressora?' })
  expect(dialog).toHaveTextContent('Passo 1 de 4')
  expect(screen.getAllByRole('radio').length).toBeGreaterThan(60)
  await userEvent.click(screen.getByRole('button', { name: 'Pular' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(async () => expect((await db.settings.get(SETTINGS_ID))?.onboardingDoneAt).toBeTruthy())
})

test('os 4 passos gravam impressora, nome e custos e levam ao orçamento', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp()
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  expect(screen.getByText('Nenhuma escolhida: fica a de exemplo.')).toBeInTheDocument()
  await pick('p1s', /^Bambu Lab P1S/)
  expect(screen.getByRole('dialog')).toHaveTextContent('Consumo médio de 105 W (dado do fabricante), até 500 mm/s.')
  expect(screen.getByRole('dialog')).toHaveTextContent('Bambu Lab P1S · 105 W')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  await screen.findByRole('heading', { name: 'Seu nome no orçamento' })
  await userEvent.type(screen.getByLabelText('Nome no orçamento'), 'Ateliê da Ana')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  await screen.findByRole('heading', { name: 'Seus custos' })
  const paid = screen.getByLabelText('Quanto você pagou na impressora')
  expect(paid).toHaveValue('5000,00')
  await userEvent.clear(paid)
  await userEvent.type(paid, '4500')
  const kg = screen.getByLabelText('Quanto você paga no kg do filamento?')
  expect(kg).toHaveValue('100,00')
  await userEvent.clear(kg)
  await userEvent.type(kg, '129,90')
  const kwh = screen.getByLabelText('Quanto custa o kWh?')
  await userEvent.clear(kwh)
  await userEvent.type(kwh, '1,05')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  await screen.findByRole('heading', { name: 'Pronto.' })
  await userEvent.click(screen.getByRole('button', { name: 'Fazer um orçamento' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)

  const r = repos(db)
  expect(await r.settings.get(SETTINGS_ID)).toMatchObject({ headerName: 'Ateliê da Ana', energyCentsPerKwh: 105 })
  await waitFor(async () => expect((await r.settings.get(SETTINGS_ID))?.onboardingDoneAt).toBeTruthy())
  const printers = await r.printers.list()
  expect(printers).toHaveLength(1)
  // sem agente na conta: a IA de falhas não liga sozinha
  expect(printers[0]).toMatchObject({ id: 'seed-printer-exemplo', name: 'Bambu Lab P1S', powerW: 105, purchaseCents: 450000, gramsPerHour: 20 })
  expect((await r.filaments.get('seed-filament-pla'))?.pricePaidCents).toBe(12990)
  // a impressora escolhida vira a padrão do orçamento novo, mesmo fechando o app
  expect(JSON.parse(localStorage.getItem(LAST_QUOTE_DEFAULTS_KEY) ?? '{}')).toMatchObject({ printerId: 'seed-printer-exemplo' })
})

test('"Orçar agora" no 1º passo grava a impressora e já leva ao orçamento', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp('/config')
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await pick('ender 3 v3 se', /Creality Ender 3 V3 SE/)
  await userEvent.click(screen.getByRole('button', { name: 'Orçar agora' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/))
  const [p] = await repos(db).printers.list()
  expect(p).toMatchObject({ id: 'seed-printer-exemplo', name: 'Creality Ender 3 V3 SE', powerW: 110, purchaseCents: 170000 })
  await waitFor(async () => expect((await db.settings.get(SETTINGS_ID))?.onboardingDoneAt).toBeTruthy())
})

test('"Outra" pede nome e potência; o preço pago vem no passo de custos', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp()
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await userEvent.click(screen.getByRole('radio', { name: /Outra/ }))
  await userEvent.type(screen.getByLabelText('Nome da impressora'), 'Ender 3 da oficina')
  const w = screen.getByLabelText('Potência média (W)')
  await userEvent.clear(w)
  await userEvent.type(w, '100')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Seu nome no orçamento' })
  const [p] = await repos(db).printers.list()
  expect(p).toMatchObject({ id: 'seed-printer-exemplo', name: 'Ender 3 da oficina', powerW: 100, purchaseCents: 180000, lifeHours: 5000 })
  // Voltar mostra o passo anterior
  await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
  expect(await screen.findByRole('heading', { name: 'Qual a sua impressora?' })).toHaveFocus()
})

test('busca sem resultado aponta para "Outra"', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp()
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await userEvent.type(screen.getByLabelText('Buscar impressora'), 'impressora inventada')
  expect(screen.getByRole('status')).toHaveTextContent('Nenhuma impressora com “impressora inventada”. Escolha Outra e digite os dados.')
  expect(screen.getAllByRole('radio')).toHaveLength(1)
})

test('sem escolher modelo, "Continuar" mantém a impressora de exemplo', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp()
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Seu nome no orçamento' })
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Seus custos' })
  expect((await repos(db).printers.list()).map((p) => p.name)).toEqual(['Bambu Lab A1 Mini (exemplo)'])
  expect((await db.settings.get(SETTINGS_ID))?.headerName).toBe('PrintHub 3D')
})

test('refazendo com várias impressoras: voltar e trocar o modelo não cria outra', async () => {
  const r = repos(db)
  await r.printers.save({ id: 'p2', name: 'Minha Ender', powerW: 120, purchaseCents: 150000, lifeHours: 4000, maintenanceCentsPerHour: 20, updatedAt: '', deleted: false })
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  await r.settings.update(SETTINGS_ID, (s) => ({ ...s, onboardingDoneAt: '2026-12-01T00:00:00.000Z' }))
  renderApp()
  await userEvent.click(screen.getByRole('button', { name: 'Refazer' }))
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await pick('a1 mini', /Bambu Lab A1 Mini/)
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Seu nome no orçamento' })
  await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await userEvent.clear(screen.getByLabelText('Buscar impressora'))
  await pick('k1c', /Creality K1C/)
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Seu nome no orçamento' })
  const names = (await r.printers.list()).map((p) => p.name).sort()
  // a de exemplo vira a escolhida; trocar de ideia muda a mesma, sem duplicar
  expect(names).toEqual(['Creality K1C', 'Minha Ender'])
})

test('quem já viu não recebe de novo, mas "Refazer" abre de novo', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  await repos(db).settings.update(SETTINGS_ID, (s) => ({ ...s, onboardingDoneAt: '2026-12-01T00:00:00.000Z', headerName: 'Loja X' }))
  renderApp()
  await userEvent.click(screen.getByRole('button', { name: 'Refazer' }))
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  expect(await screen.findByLabelText('Nome no orçamento')).toHaveValue('Loja X')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
