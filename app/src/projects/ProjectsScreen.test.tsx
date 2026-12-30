import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { beforeEach, expect, test } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { SEED_CHANNELS, SEED_FILAMENTS, SEED_SETTINGS } from '../db/seeds'
import type { Project } from '../domain/types'
import { newProject } from '../project/record'
import { ProjectsScreen } from './ProjectsScreen'
import { TEST_PRINTERS, seedTestData } from '../test/fixtures'

const ctx = { printers: TEST_PRINTERS, channels: SEED_CHANNELS, filaments: SEED_FILAMENTS, settings: SEED_SETTINGS }

function proj(over: Partial<Project>): Project {
  return { ...newProject(ctx, '2026-10-01T10:00:00.000Z'), ...over }
}

function ProjectPage() {
  return <p>Abriu {useParams().id}</p>
}

function renderScreen() {
  render(
    <MemoryRouter initialEntries={['/projetos']}>
      <Routes>
        <Route path="/projetos" element={<ProjectsScreen today="2026-10-14" />} />
        <Route path="/projeto/:id" element={<ProjectPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  await seedTestData(db)
})

test('sem projetos mostra o aviso de lista vazia', async () => {
  renderScreen()
  expect(await screen.findByText('Nenhum projeto ainda. Crie um ou promova um orçamento aprovado.')).toBeInTheDocument()
})

test('mostra nome, cliente, status, prazo, progresso e marca vencido em vermelho', async () => {
  const base = newProject(ctx)
  const done = { ...base.parts[0], status: 'printed' as const }
  await repo.projects.save(proj({ name: 'Vaso', customer: 'Ana', dueDate: '2026-10-10', parts: [done, { ...done, id: 'x', status: 'todo' }] }))
  await repo.projects.save(proj({ name: 'Suporte', dueDate: '2026-10-20' }))
  renderScreen()
  expect(await screen.findByText('Vaso')).toBeInTheDocument()
  expect(screen.getByText('Ana')).toBeInTheDocument()
  expect(screen.getByText('1/2 impressas')).toBeInTheDocument()
  expect(screen.getByText('10/10')).toHaveClass('text-danger')
  expect(screen.getByText('20/10')).not.toHaveClass('text-danger')
})

test('entregue com prazo passado não fica vermelho e só aparece em Todos', async () => {
  await repo.projects.save(proj({ name: 'Caixa', status: 'delivered', dueDate: '2026-10-01' }))
  renderScreen()
  await userEvent.selectOptions(await screen.findByLabelText('Status'), 'Todos')
  expect(await screen.findByText('Caixa')).toBeInTheDocument()
  expect(screen.getByText('01/10')).not.toHaveClass('text-danger')
})

test('padrão Em aberto esconde entregues; busca filtra por cliente', async () => {
  await repo.projects.save(proj({ name: 'Caixa', status: 'delivered' }))
  await repo.projects.save(proj({ name: 'Vaso', customer: 'Ana' }))
  await repo.projects.save(proj({ name: 'Suporte', customer: 'Bruno' }))
  renderScreen()
  expect(await screen.findByText('Vaso')).toBeInTheDocument()
  expect(screen.queryByText('Caixa')).toBeNull()
  await userEvent.type(screen.getByLabelText('Buscar'), 'bruno')
  await waitFor(() => expect(screen.queryByText('Vaso')).toBeNull())
  expect(screen.getByText('Suporte')).toBeInTheDocument()
})

test('Novo projeto cria, salva e navega para o projeto', async () => {
  renderScreen()
  await userEvent.click(await screen.findByRole('button', { name: 'Novo projeto' }))
  const opened = await screen.findByText(/^Abriu /)
  const id = opened.textContent!.replace('Abriu ', '')
  expect(await repo.projects.get(id)).toBeDefined()
})

test('filtro sem resultados mostra estado vazio e Ver todos mostra tudo', async () => {
  await repo.projects.save(proj({ name: 'Caixa', status: 'delivered' }))
  renderScreen()
  expect(await screen.findByText('Nenhum projeto em aberto.')).toBeInTheDocument()
  expect(screen.queryByText('Nenhum projeto ainda. Crie um ou promova um orçamento aprovado.')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Ver todos' }))
  expect(await screen.findByText('Caixa')).toBeInTheDocument()
  expect(screen.getByLabelText('Status')).toHaveValue('all')
})

test('busca sem resultados mostra estado vazio e Ver todos limpa a busca', async () => {
  await repo.projects.save(proj({ name: 'Vaso' }))
  renderScreen()
  await userEvent.selectOptions(await screen.findByLabelText('Status'), 'Todos')
  await userEvent.type(screen.getByLabelText('Buscar'), 'zzz')
  expect(screen.getByText('Nenhum projeto encontrado.')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Ver todos' }))
  expect(screen.getByLabelText('Buscar')).toHaveValue('')
  expect(await screen.findByText('Vaso')).toBeInTheDocument()
})
