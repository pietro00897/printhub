import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { PrintHubDB } from '../../db/db'
import { repos } from '../../db/repo'
import { SETTINGS_ID, ensureSeeds } from '../../db/seeds'
import { AgentModeProvider } from '../agentMode'
import { FIRST_SYNC_KEY } from '../firstSync'
import { OnboardingProvider } from './OnboardingProvider'
import { useOnboarding } from './onboardingContext'

let db: PrintHubDB
beforeEach(async () => {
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

test('conta nova: abre sozinha depois da 1ª sincronização e "Pular" marca como visto', async () => {
  renderApp()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  const dialog = await screen.findByRole('dialog', { name: 'Como seu nome ou da sua loja aparece pro cliente?' })
  expect(dialog).toHaveTextContent('Passo 1 de 4')
  await userEvent.click(screen.getByRole('button', { name: 'Pular' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(async () => expect((await db.settings.get(SETTINGS_ID))?.onboardingDoneAt).toBeTruthy())
})

test('os 4 passos gravam nome, impressora, filamento e energia e levam ao orçamento', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp()
  await screen.findByRole('dialog')
  await userEvent.type(await screen.findByLabelText('Nome no orçamento'), 'Ateliê da Ana')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  expect(screen.getByText(/Ela entra no lugar da Bambu Lab A1 Mini \(exemplo\)/)).toBeInTheDocument()
  await userEvent.selectOptions(screen.getByLabelText('Modelo'), 'Bambu Lab P1S')
  expect(screen.getByRole('dialog')).toHaveTextContent(/Valores típicos estimados/)
  const paid = screen.getByLabelText('Quanto você pagou nela')
  expect(paid).toHaveValue('6000,00')
  await userEvent.clear(paid)
  await userEvent.type(paid, '5500')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  await screen.findByRole('heading', { name: 'Filamento e energia' })
  expect(screen.getByLabelText('Quanto custa o kWh?')).toHaveAccessibleDescription(/Confira na sua conta de luz/)
  const kg = screen.getByLabelText('Quanto você paga no kg do filamento?')
  expect(kg).toHaveValue('100,00')
  await userEvent.clear(kg)
  await userEvent.type(kg, '129,90')
  const kwh = screen.getByLabelText('Quanto custa o kWh?')
  await userEvent.clear(kwh)
  await userEvent.type(kwh, '1,05')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))

  await screen.findByRole('heading', { name: 'Pronto.' })
  expect(screen.getByText('Suba um arquivo fatiado ou digite tempo e gramas para ver o preço.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Fazer um orçamento' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)

  const r = repos(db)
  const s = await r.settings.get(SETTINGS_ID)
  expect(s).toMatchObject({ headerName: 'Ateliê da Ana', energyCentsPerKwh: 105 })
  await waitFor(async () => expect((await r.settings.get(SETTINGS_ID))?.onboardingDoneAt).toBeTruthy())
  const printers = await r.printers.list()
  expect(printers).toHaveLength(1)
  // sem agente na conta: a IA de falhas não liga sozinha
  expect(printers[0]).toMatchObject({ id: 'seed-printer-exemplo', name: 'Bambu Lab P1S', powerW: 140, purchaseCents: 550000 })
  expect((await r.filaments.get('seed-filament-pla'))?.pricePaidCents).toBe(12990)
})

test('"Outra" pede nome, potência e preço pago', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp()
  await screen.findByLabelText('Nome no orçamento')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await userEvent.selectOptions(screen.getByLabelText('Modelo'), 'Outra')
  await userEvent.type(screen.getByLabelText('Nome da impressora'), 'Ender 3 da oficina')
  const w = screen.getByLabelText('Potência média (W)')
  await userEvent.clear(w)
  await userEvent.type(w, '100')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Filamento e energia' })
  const [p] = await repos(db).printers.list()
  expect(p).toMatchObject({ id: 'seed-printer-exemplo', name: 'Ender 3 da oficina', powerW: 100, purchaseCents: 200000, lifeHours: 5000 })
  // Voltar mostra o passo anterior
  await userEvent.click(screen.getByRole('button', { name: 'Voltar' }))
  expect(await screen.findByRole('heading', { name: 'Qual a sua impressora?' })).toHaveFocus()
})

test('sem escolher modelo, "Continuar" mantém a impressora de exemplo', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  renderApp()
  await screen.findByLabelText('Nome no orçamento')
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Qual a sua impressora?' })
  await userEvent.click(screen.getByRole('button', { name: 'Continuar' }))
  await screen.findByRole('heading', { name: 'Filamento e energia' })
  expect((await repos(db).printers.list()).map((p) => p.name)).toEqual(['Bambu Lab A1 Mini (exemplo)'])
  expect((await db.settings.get(SETTINGS_ID))?.headerName).toBe('PrintHub 3D')
})

test('quem já viu não recebe de novo, mas "Refazer" abre de novo', async () => {
  await db.meta.put({ key: FIRST_SYNC_KEY, value: 'x' })
  await repos(db).settings.update(SETTINGS_ID, (s) => ({ ...s, onboardingDoneAt: '2026-12-01T00:00:00.000Z', headerName: 'Loja X' }))
  renderApp()
  await userEvent.click(screen.getByRole('button', { name: 'Refazer' }))
  await screen.findByRole('dialog')
  expect(await screen.findByLabelText('Nome no orçamento')).toHaveValue('Loja X')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})
