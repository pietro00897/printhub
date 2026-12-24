import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test } from 'vitest'
import { getDeviceLocation, setDeviceLocation } from '../db/deviceLocation'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { createSpools } from '../stock/stockService'
import { LocationsSection } from './LocationsSection'
import { SettingsScreen } from './SettingsScreen'
import { SETTINGS_ID } from '../db/seeds'
import { seedTestData } from '../test/fixtures'

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

const names = async () => (await repo.locations.list()).filter((l) => !l.archived).sort((a, b) => a.order - b.order).map((l) => l.name)

test('lista os locais seed em ordem', async () => {
  render(<LocationsSection />)
  expect(await screen.findByDisplayValue('Casa A')).toBeInTheDocument()
  expect(screen.getByDisplayValue('Em trânsito')).toBeInTheDocument()
})

test('renomeia no blur', async () => {
  render(<LocationsSection />)
  const input = await screen.findByDisplayValue('Casa B')
  await userEvent.clear(input)
  await userEvent.type(input, 'Casa Beta')
  await userEvent.tab()
  await waitFor(async () => expect(await names()).toContain('Casa Beta'))
})

test('sobe e desce trocando a ordem', async () => {
  render(<LocationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Subir Casa B' }))
  await waitFor(async () => expect(await names()).toEqual(['Casa B', 'Casa A', 'Em trânsito']))
  await userEvent.click(screen.getByRole('button', { name: 'Descer Casa B' }))
  await waitFor(async () => expect(await names()).toEqual(['Casa A', 'Casa B', 'Em trânsito']))
})

test('adiciona local com nome obrigatório', async () => {
  render(<LocationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Adicionar local' }))
  await waitFor(async () => expect(await names()).toHaveLength(3))
  await userEvent.type(screen.getByLabelText('Novo local'), 'Oficina')
  await userEvent.click(screen.getByRole('button', { name: 'Adicionar local' }))
  await waitFor(async () => expect(await names()).toEqual(['Casa A', 'Casa B', 'Em trânsito', 'Oficina']))
})

test('arquiva local vazio e restaura; bloqueia com rolos ativos', async () => {
  const [fil] = await repo.filaments.list()
  await createSpools({ filamentId: fil.id, locationId: 'seed-location-casa-a', initialNetG: 1000, tareG: 200, quantity: 2 }, new Date(), db)
  render(<LocationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Arquivar Casa A' }))
  expect(await screen.findByText('Mova os 2 rolos ativos antes de arquivar Casa A')).toBeInTheDocument()
  await waitFor(async () => expect(await names()).toContain('Casa A'))

  await userEvent.click(screen.getByRole('button', { name: 'Arquivar Casa B' }))
  await waitFor(async () => expect(await names()).not.toContain('Casa B'))
  await userEvent.click(await screen.findByText(/Arquivados/))
  await userEvent.click(screen.getByRole('button', { name: 'Restaurar Casa B' }))
  await waitFor(async () => expect(await names()).toContain('Casa B'))
})

test('define o local deste aparelho', async () => {
  render(<LocationsSection />)
  await userEvent.selectOptions(await screen.findByLabelText('Este aparelho fica em'), 'seed-location-casa-b')
  await waitFor(async () => expect(await getDeviceLocation()).toBe('seed-location-casa-b'))
})

test('Config salva o limite de estoque baixo', async () => {
  render(<SettingsScreen />)
  const f = await screen.findByLabelText('Estoque baixo abaixo de (g)')
  await userEvent.clear(f)
  await userEvent.type(f, '200')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar custos' }))
  await waitFor(async () => expect((await repo.settings.get(SETTINGS_ID))?.lowStockG).toBe(200))
})

test('arquivar o local do aparelho limpa a escolha', async () => {
  await setDeviceLocation('seed-location-casa-b')
  render(<LocationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Arquivar Casa B' }))
  await waitFor(async () => expect(await getDeviceLocation()).toBeNull())
})

test('o seletor ignora um local do aparelho arquivado ou inexistente', async () => {
  await setDeviceLocation('seed-location-casa-b')
  await repo.locations.update('seed-location-casa-b', (l) => ({ ...l, archived: true }))
  render(<LocationsSection />)
  expect(await screen.findByLabelText('Este aparelho fica em')).toHaveValue('')
})

test('subir troca as duas linhas de uma vez (ambas sujas com o mesmo updatedAt)', async () => {
  await db.locations.toCollection().modify({ dirty: 0 })
  render(<LocationsSection />)
  await userEvent.click(await screen.findByRole('button', { name: 'Subir Casa B' }))
  await waitFor(async () => expect(await db.locations.where('dirty').equals(1).count()).toBe(2))
  const rows = await db.locations.where('dirty').equals(1).toArray()
  expect(new Set(rows.map((r) => r.updatedAt)).size).toBe(1)
})
