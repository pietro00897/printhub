import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { ensureSeeds } from '../db/seeds'
import { formatBRL } from '../domain/money'
import type { Filament } from '../domain/types'
import { DRAFT_KEY } from './importDraft'
import { StockImportScreen } from './StockImportScreen'

const mocks = vi.hoisted(() => ({ fail: false, calls: 0 }))
vi.mock('./importService', async (orig) => {
  const real = await orig<typeof import('./importService')>()
  return {
    ...real,
    launchStockImport: vi.fn(async (...args: Parameters<typeof real.launchStockImport>) => {
      mocks.calls++
      if (mocks.fail) throw new Error('falha simulada')
      return real.launchStockImport(...args)
    }),
  }
})

const fil = (id: string, type: string, colorName: string, colorHex: string, price = 7900): Filament => ({
  id, brand: 'Voolt', type, colorName, colorHex, pricePaidCents: price, spoolWeightG: 1000, archived: false, updatedAt: '', deleted: false,
})
const LIST = ['3 PETG preto 1kg Voolt 89', '2 ABS vermelho 1kg Outra 95', 'PLA branco neve Voolt 60', 'zzzz qqq'].join('\n')

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/estoque/lancar']}>
      <Routes>
        <Route path="/estoque/lancar" element={<StockImportScreen />} />
        <Route path="/estoque" element={<p>Tela do estoque</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

async function paste(text: string) {
  const box = await screen.findByLabelText('Cole a planilha ou a lista')
  fireEvent.change(box, { target: { value: text } })
  const read = screen.getByRole('button', { name: /^Ler (lista|e adicionar)$/ })
  await waitFor(() => expect(read).toBeEnabled())
  await userEvent.click(read)
}
const row = (n: number) => screen.getByRole('listitem', { name: new RegExp(`^Linha ${n},`) })
const launchBtn = () => screen.getByRole('button', { name: /^Lançar \d+ carret|^Tentar de novo|^Lançando/ })
const counts = async () => ({
  filaments: (await repo.filaments.list()).length,
  spools: (await repo.spools.list()).length,
  events: (await repo.spoolEvents.list()).length,
})

beforeEach(async () => {
  mocks.fail = false
  mocks.calls = 0
  sessionStorage.clear()
  await db.delete()
  await db.open()
  await ensureSeeds(db)
  for (const f of [fil('f1', 'PETG', 'Preto', '#1a1a1a'), fil('f2', 'PLA', 'Branco', '#ffffff'), fil('f3', 'PLA', 'Branco gelo', '#f2f2f2')]) await repo.filaments.save(f)
})

test('vazio: Ler lista desabilitado e dica ligada ao campo', async () => {
  renderScreen()
  const box = await screen.findByLabelText('Cole a planilha ou a lista')
  expect(screen.getByRole('button', { name: 'Ler lista' })).toBeDisabled()
  expect(box).toHaveAccessibleDescription(/Uma compra por linha/)
  expect(screen.queryByRole('list', { name: 'Prévia da lista' })).toBeNull()
})

test('lê a lista: selos, resumo, nomes únicos e foco no título; nada vai ao banco antes do Lançar', async () => {
  const before = await counts()
  renderScreen()
  await paste(LIST)
  const list = screen.getByRole('list', { name: 'Prévia da lista' })
  expect(within(list).getAllByRole('listitem')).toHaveLength(4)
  expect(screen.getByRole('heading', { name: 'Prévia · 4 linhas' })).toHaveFocus()
  expect(screen.getByText('2 prontas · 1 para conferir · 1 não entendida')).toBeInTheDocument()
  expect(row(1)).toHaveAccessibleName(/existe, PETG Preto \(Voolt\)/)
  expect(row(2)).toHaveAccessibleName(/novo/)
  expect(row(3)).toHaveAccessibleName(/conferir/)
  expect(row(4)).toHaveAccessibleName(/não entendi/)
  expect(screen.getByRole('textbox', { name: 'Texto da linha 4' })).toHaveValue('zzzz qqq')
  for (const n of [2, 3]) {
    expect(within(row(n)).getByRole('textbox', { name: `Quantidade da linha ${n}` })).toBeInTheDocument()
    expect(within(row(n)).getByRole('textbox', { name: `Peso líquido da linha ${n}` })).toBeInTheDocument()
    expect(within(row(n)).getByRole('textbox', { name: `Preço pago da linha ${n}` })).toBeInTheDocument()
    expect(within(row(n)).getByRole('combobox', { name: `Local da linha ${n}` })).toBeInTheDocument()
  }
  expect(within(row(2)).getByRole('textbox', { name: 'Marca da linha 2' })).toHaveValue('Outra')
  expect(await counts()).toEqual(before)
})

test('cabeçalho reconhecido e ordem usada sem cabeçalho', async () => {
  renderScreen()
  await paste('Marca;Tipo;Cor;Peso;Preço;Qtd\nVoolt;PETG;Preto;1kg;79;2')
  expect(screen.getByText(/^Colunas lidas: Marca, Tipo, Cor, Peso, Preço, Qtd/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Descartar lista' }))
  await userEvent.click(screen.getByRole('button', { name: 'Sim, descartar' }))
  await paste('Voolt;PETG;Preto;1kg;79;2')
  expect(screen.getByText(/^Sem cabeçalho: li na ordem Marca, Tipo, Cor, Peso, Preço, Qtd/)).toBeInTheDocument()
})

test('100 linhas viram 100 linhas na prévia', async () => {
  renderScreen()
  await paste(Array.from({ length: 100 }, (_, i) => `1 PETG preto 1kg Voolt ${70 + (i % 5)}`).join('\n'))
  expect(within(screen.getByRole('list', { name: 'Prévia da lista' })).getAllByRole('listitem')).toHaveLength(100)
})

test('D3: conferir vem com o parecido escolhido, aberta, com os outros no select, e o rodapé avisa', async () => {
  renderScreen()
  await paste(LIST)
  const pick = within(row(3)).getByRole('combobox', { name: 'Filamento da linha 3' }) as HTMLSelectElement
  expect(pick.value).not.toBe('')
  const labels = Array.from(pick.options).map((o) => o.text)
  expect(labels[0]).toBe('Escolha o filamento')
  expect(labels[labels.length - 1]).toBe('Criar filamento novo')
  expect(labels.filter((l) => l.startsWith('PLA Branco')).length).toBeGreaterThanOrEqual(2)
  expect(screen.getByText('1 linha com filamento escolhido automaticamente. Confira antes de lançar.')).toBeInTheDocument()
  // mexer no select zera o aviso
  const other = Array.from(pick.options).find((o) => o.value && o.value !== pick.value && o.value !== '__new')!
  await userEvent.selectOptions(pick, other.value)
  expect(screen.queryByText(/escolhido automaticamente/)).toBeNull()
})

test('D3: linha autoPicked não bloqueia o Lançar', async () => {
  renderScreen()
  await paste('PLA branco neve Voolt 60')
  expect(screen.getByText(/escolhido automaticamente/)).toBeInTheDocument()
  expect(launchBtn()).toBeEnabled()
})

test('"Criar filamento novo" mostra Marca, Tipo, Cor e Amostra', async () => {
  renderScreen()
  await paste('PLA branco neve Voolt 60')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filamento da linha 1' }), 'Criar filamento novo')
  for (const f of ['Marca', 'Tipo', 'Cor', 'Amostra']) expect(screen.getByLabelText(`${f} da linha 1`)).toBeInTheDocument()
  expect(screen.getByText('estimada')).toBeInTheDocument()
})

test('local padrão e Aplicar a todas', async () => {
  renderScreen()
  await paste('1 ABS vermelho 1kg Outra 95\n1 ABS azul 1kg Outra 95')
  const loc = (n: number) => within(row(n)).getByRole('combobox', { name: `Local da linha ${n}` }) as HTMLSelectElement
  expect(loc(1).selectedOptions[0].text).toBe('Casa A')
  await userEvent.selectOptions(screen.getByLabelText('Local de todas'), 'Casa B')
  await userEvent.click(screen.getByRole('button', { name: 'Aplicar a todas' }))
  expect(loc(1).selectedOptions[0].text).toBe('Casa B')
  expect(loc(2).selectedOptions[0].text).toBe('Casa B')
  expect(screen.getByText('Local Casa B aplicado a 2 linhas.')).toBeInTheDocument()
  await userEvent.selectOptions(loc(2), 'Casa A')
  expect(loc(1).selectedOptions[0].text).toBe('Casa B')
  expect(loc(2).selectedOptions[0].text).toBe('Casa A')
})

test('erros de campo marcam aria-invalid, bloqueiam o Lançar e a barra diz o que falta', async () => {
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 95')
  const qty = within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })
  await userEvent.clear(qty)
  await userEvent.type(qty, '60')
  expect(qty).toHaveValue('60')
  expect(within(row(1)).getByText('Use de 1 a 50.')).toBeInTheDocument()
  const status = screen.getAllByRole('status').find((s) => /Corrija/.test(s.textContent ?? ''))
  expect(status).toHaveTextContent('Corrija 1 campo')
  expect(launchBtn()).toBeDisabled()
  await userEvent.clear(qty)
  await userEvent.type(qty, '2')
  const price = within(row(1)).getByRole('textbox', { name: 'Preço pago da linha 1' })
  await userEvent.clear(price)
  expect(price).toBeInvalid()
  expect(within(row(1)).getByText('Informe o preço.')).toBeInTheDocument()
  const weight = within(row(1)).getByRole('textbox', { name: 'Peso líquido da linha 1' })
  await userEvent.clear(weight)
  expect(weight).toBeInvalid()
  expect(launchBtn()).toBeDisabled()
  await userEvent.type(price, '95')
  await userEvent.type(weight, '1000')
  expect(launchBtn()).toBeEnabled()
})

test('preço diferente num "existe" mostra o aviso exato', async () => {
  renderScreen()
  await paste('3 PETG preto 1kg Voolt 89')
  const warn = `Preço novo: ${formatBRL(8900)} (era ${formatBRL(7900)}). Vale para orçamentos novos.`.replace(/\s/g, ' ')
  expect(await screen.findByText(warn)).toBeInTheDocument()
  expect(within(row(1)).getByRole('textbox', { name: 'Preço pago da linha 1' })).toHaveAccessibleDescription(expect.stringContaining('Preço novo'))
})

test('D1: "existe" sem pendência fica compacta com Editar; com aviso de preço fica aberta', async () => {
  renderScreen()
  await paste('3 PETG preto 1kg Voolt 79\n1 PLA branco 1kg Voolt 89')
  expect(within(row(1)).queryByRole('textbox', { name: 'Quantidade da linha 1' })).toBeNull()
  expect(within(row(1)).getByText(/3 × 1\.000 g/)).toBeInTheDocument()
  expect(within(row(2)).getByRole('textbox', { name: 'Quantidade da linha 2' })).toBeInTheDocument()
  expect(within(row(1)).queryByRole('button', { name: 'Editar linha 1' })).toBeNull()
  await userEvent.click(within(row(1)).getByRole('button', { name: /^Editar linha 1, PETG/ }))
  expect(within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })).toHaveValue('3')
  expect(within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })).toHaveFocus()
})

test('linha compacta: remover continua separado e nao abre a linha', async () => {
  renderScreen()
  await paste('3 PETG preto 1kg Voolt 79\n1 PLA branco 1kg Voolt 89')
  const open = within(row(1)).getByRole('button', { name: /^Editar linha 1, PETG/ })
  const remove = within(row(1)).getByRole('button', { name: 'Remover linha 1' })
  expect(open.contains(remove)).toBe(false)
  await userEvent.click(remove)
  expect(screen.getByRole('heading', { name: 'Prévia · 1 linha' })).toBeInTheDocument()
})

test('remover atualiza o resumo e leva o foco à linha seguinte', async () => {
  renderScreen()
  await paste('1 ABS vermelho 1kg Outra 95\n2 ABS azul 1kg Outra 95\n3 ABS verde 1kg Outra 95')
  expect(screen.getByRole('heading', { name: 'Prévia · 3 linhas' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remover linha 2' }))
  expect(screen.getByRole('heading', { name: 'Prévia · 2 linhas' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Remover linha 3' })).toHaveFocus()
  expect(screen.getByText('Linha 2 removida.')).toBeInTheDocument()
  expect(launchBtn()).toHaveTextContent('Lançar 4 carretéis')
})

test('não entendida: Ler de novo corrige; Descartar remove; bloqueia o Lançar enquanto pendente', async () => {
  renderScreen()
  await paste('1 ABS vermelho 1kg Outra 95\nzzzz qqq\nwwww')
  expect(screen.getByText(/Resolva 2 linhas não entendidas/)).toBeInTheDocument()
  expect(launchBtn()).toBeDisabled()
  const txt = screen.getByRole('textbox', { name: 'Texto da linha 2' })
  await userEvent.clear(txt)
  await userEvent.type(txt, '2 PETG preto 1kg Voolt 79')
  await userEvent.click(screen.getByRole('button', { name: 'Ler de novo a linha 2' }))
  expect(row(2)).toHaveAccessibleName(/existe/)
  await userEvent.click(screen.getByRole('button', { name: 'Descartar a linha 3' }))
  expect(screen.queryByText(/Resolva/)).toBeNull()
  expect(launchBtn()).toBeEnabled()
})

test('filtro Para conferir e Ir para a próxima', async () => {
  renderScreen()
  await paste(LIST)
  await userEvent.click(screen.getByRole('button', { name: /^Para conferir \(2\)/ }))
  expect(within(screen.getByRole('list', { name: 'Prévia da lista' })).getAllByRole('listitem')).toHaveLength(2)
  await userEvent.click(screen.getByRole('button', { name: 'Todas' }))
  await userEvent.click(screen.getByRole('button', { name: 'Ir para a próxima' }))
  expect(within(row(3)).getByRole('combobox', { name: 'Filamento da linha 3' })).toHaveFocus()
})

test('Colar mais linhas e Ler e adicionar mantêm as edições e numeram em seguida', async () => {
  renderScreen()
  await paste('1 ABS vermelho 1kg Outra 95')
  expect(screen.getByText('Texto colado · 1 linha')).toBeInTheDocument()
  const qty = within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })
  await userEvent.clear(qty)
  await userEvent.type(qty, '7')
  await userEvent.click(screen.getByRole('button', { name: 'Colar mais linhas' }))
  await paste('2 ABS azul 1kg Outra 95')
  expect(within(screen.getByRole('list', { name: 'Prévia da lista' })).getAllByRole('listitem')).toHaveLength(2)
  expect(within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })).toHaveValue('7')
  expect(within(row(2)).getByRole('textbox', { name: 'Quantidade da linha 2' })).toHaveValue('2')
})

test('Enter num campo não lança', async () => {
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 95')
  await userEvent.type(within(row(1)).getByRole('textbox', { name: 'Marca da linha 1' }), '{Enter}')
  expect(mocks.calls).toBe(0)
  expect(await counts()).toMatchObject({ spools: 0 })
})

test('Lançar grava tudo, mostra o resumo e apaga o rascunho; duplo clique não duplica', async () => {
  renderScreen()
  await paste('3 PETG preto 1kg Voolt 89\n2 ABS vermelho 1kg Outra 95')
  expect(sessionStorage.getItem(DRAFT_KEY)).not.toBeNull()
  await userEvent.dblClick(launchBtn())
  const title = await screen.findByRole('heading', { name: 'Lista lançada' })
  expect(title).toHaveFocus()
  expect(screen.getByText('5 carretéis criados (R-001 a R-005) · 1 filamento novo · 1 preço atualizado')).toBeInTheDocument()
  expect(mocks.calls).toBe(1)
  expect(await counts()).toMatchObject({ spools: 5, events: 5 })
  expect((await repo.filaments.list()).find((f) => f.id === 'f1')?.pricePaidCents).toBe(8900)
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  expect(screen.getByRole('link', { name: 'Ver estoque' })).toHaveAttribute('href', '/estoque')
  await userEvent.click(screen.getByRole('button', { name: 'Lançar outra lista' }))
  expect(await screen.findByLabelText('Cole a planilha ou a lista')).toBeInTheDocument()
})

test('falha na gravação: mensagem, nada gravado, prévia editável; tentar de novo lança com o mesmo lote', async () => {
  mocks.fail = true
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 95')
  const before = await counts()
  await userEvent.click(launchBtn())
  const msg = await screen.findByText('Não deu para lançar. Nada foi gravado. Tente de novo.')
  expect(msg).toHaveFocus()
  expect(await counts()).toEqual(before)
  const qty = within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })
  expect(qty).toBeEnabled()
  const batch = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}').batchId
  mocks.fail = false
  await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
  await screen.findByRole('heading', { name: 'Lista lançada' })
  expect(typeof batch).toBe('string')
  expect(await counts()).toMatchObject({ spools: 2 })
})

test('rascunho: voltar à tela restaura a prévia e o lote; Descartar lista apaga', async () => {
  const first = renderScreen()
  await paste('2 ABS vermelho 1kg Outra 95')
  const batch = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}').batchId
  const qty = within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })
  await userEvent.clear(qty)
  await userEvent.type(qty, '4')
  first.unmount()
  renderScreen()
  expect(await screen.findByRole('heading', { name: 'Prévia · 1 linha' })).toBeInTheDocument()
  expect(within(row(1)).getByRole('textbox', { name: 'Quantidade da linha 1' })).toHaveValue('4')
  expect(JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}').batchId).toBe(batch)
  await userEvent.click(screen.getByRole('button', { name: 'Descartar lista' }))
  expect(screen.getByText('Descartar a linha?')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Sim, descartar' }))
  expect(sessionStorage.getItem(DRAFT_KEY)).toBeNull()
  expect(screen.queryByRole('list', { name: 'Prévia da lista' })).toBeNull()
})

test('sessionStorage indisponível não quebra a tela', async () => {
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('cheio')
  })
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 95')
  expect(screen.getByRole('list', { name: 'Prévia da lista' })).toBeInTheDocument()
  spy.mockRestore()
})

test('F4: o total no botão soma só as linhas válidas', async () => {
  renderScreen()
  await paste('3 PETG preto 1kg Voolt 89\nzzzz qqq')
  expect(launchBtn()).toHaveTextContent(/Lançar 3 carretéis/)
})

test('F3/B4: erro marca só o campo errado', async () => {
  renderScreen()
  await paste('PLA branco neve Voolt 60')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filamento da linha 1' }), 'Criar filamento novo')
  await userEvent.clear(screen.getByLabelText('Marca da linha 1'))
  expect(screen.getByLabelText('Marca da linha 1')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Tipo da linha 1')).not.toHaveAttribute('aria-invalid')
  expect(screen.getByLabelText('Cor da linha 1')).not.toHaveAttribute('aria-invalid')
  await userEvent.clear(screen.getByLabelText('Quantidade da linha 1'))
  await userEvent.type(screen.getByLabelText('Quantidade da linha 1'), '60')
  expect(screen.getByLabelText('Quantidade da linha 1')).toHaveAttribute('aria-invalid', 'true')
})

// ---- IA5: mesmo filamento com preços diferentes ----
const sp = (t: string | null) => (t ?? '').replace(/\u00a0/g, ' ')
const BATCH = ['2 ABS vermelho 1kg Outra 89', '1 PLA branco 1kg Voolt 79', '1 ABS vermelho 1kg Outra 95', '2 PLA branco 1kg Voolt 85', '1 PLA branco 1kg Voolt 82'].join('\n')
const priceOf = (n: number) => within(row(n)).getByRole('textbox', { name: `Preço pago da linha ${n}` })

test('IA5: conflito avisa nas linhas, não bloqueia, entra em "para conferir" e a barra diz o maior', async () => {
  renderScreen()
  await paste(BATCH)
  const note13 = 'Preços diferentes para o mesmo filamento nas linhas 1 e 3: R$ 89,00 e R$ 95,00. Se lançar assim, vale o maior, R$ 95,00.'
  for (const n of [1, 3]) expect(sp(within(row(n)).getByText(/^Preços diferentes/).textContent)).toBe(note13)
  const note245 = 'Preços diferentes para o mesmo filamento nas linhas 2, 4 e 5: R$ 79,00, R$ 85,00 e R$ 82,00. Se lançar assim, vale o maior, R$ 85,00.'
  for (const n of [2, 4, 5]) {
    expect(sp(within(row(n)).getByText(/^Preços diferentes/).textContent)).toBe(note245)
    expect(sp(within(row(n)).getByText(/^Preço novo/).textContent)).toBe('Preço novo: R$ 85,00 (era R$ 79,00). Vale para orçamentos novos.')
  }
  expect(sp(screen.getByText(/filamentos com preços diferentes/).textContent)).toBe('2 filamentos com preços diferentes no lote. Se lançar assim, vale o maior preço de cada um.')
  expect(screen.getByText('5 para conferir')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Para conferir (5)' })).toBeInTheDocument()
  expect(launchBtn()).toBeEnabled()
  expect(launchBtn()).toHaveTextContent('Lançar 7 carretéis')
  expect(priceOf(3)).toHaveAccessibleDescription(/Preços diferentes para o mesmo filamento nas linhas 1 e 3/)
  expect(within(row(3)).getByRole('button', { name: /^Usar R\$.95,00 nas 2 linhas$/ })).toBeInTheDocument()
  expect(within(row(1)).getByRole('button', { name: /^Usar R\$.89,00 nas 2 linhas$/ })).toBeInTheDocument()
})

test('IA5: lançar sem mexer grava o maior uma vez por filamento', async () => {
  renderScreen()
  await paste(BATCH)
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Lista lançada' })
  const fs = await repo.filaments.list()
  expect(fs.find((f) => f.type === 'ABS')?.pricePaidCents).toBe(9500)
  expect(fs.find((f) => f.id === 'f3')?.pricePaidCents).toBe(8500)
  expect(screen.getByText(/1 preço atualizado/)).toBeInTheDocument()
  expect(screen.getByText(/7 carretéis criados/)).toBeInTheDocument()
})

test('IA5: atalho iguala, anuncia, mantém o foco no Preço e a nota some', async () => {
  renderScreen()
  await paste(BATCH)
  await userEvent.click(within(row(3)).getByRole('button', { name: /^Usar R\$.95,00 nas 2 linhas$/ }))
  expect(priceOf(1)).toHaveValue('95,00')
  expect(priceOf(3)).toHaveValue('95,00')
  expect(priceOf(3)).toHaveFocus()
  expect(sp(document.body.textContent)).toContain('Preço R$ 95,00 aplicado às linhas 1 e 3.')
  expect(within(row(1)).queryByText(/^Preços diferentes/)).toBeNull()
  expect(sp(screen.getByText(/tem preços diferentes|com preços diferentes/).textContent)).toBe('1 filamento com preços diferentes no lote. Se lançar assim, vale o maior preço.')
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Lista lançada' })
  expect((await repo.filaments.list()).find((f) => f.type === 'ABS')?.pricePaidCents).toBe(9500)
})

test('IA5: editar à mão até igualar tira a nota sem anúncio', async () => {
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 89\n1 ABS vermelho 1kg Outra 95')
  fireEvent.change(priceOf(2), { target: { value: '89,00' } })
  expect(screen.queryByText(/^Preços diferentes/)).toBeNull()
  expect(screen.queryByText(/aplicado às linhas/)).toBeNull()
  expect(screen.queryByText(/preços diferentes no lote/)).toBeNull()
})

test('IA5: remover uma linha desfaz o conflito', async () => {
  renderScreen()
  await paste(BATCH)
  await userEvent.click(screen.getByRole('button', { name: 'Remover linha 3' }))
  expect(within(row(1)).queryByText(/^Preços diferentes/)).toBeNull()
  expect(sp(screen.getByText(/preços diferentes no lote/).textContent)).toBe('1 filamento com preços diferentes no lote. Se lançar assim, vale o maior preço.')
})

test('IA5: pesos diferentes falam em R$/kg; mesmo R$/kg não avisa', async () => {
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 89\n1 ABS vermelho 500g Outra 44,50')
  expect(screen.queryByText(/^Preços diferentes/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Descartar lista' }))
  await userEvent.click(screen.getByRole('button', { name: 'Sim, descartar' }))
  await paste('2 ABS vermelho 1kg Outra 89\n1 ABS vermelho 500g Outra 52')
  expect(sp(within(row(1)).getByText(/^Preços diferentes/).textContent)).toBe('Preços diferentes para o mesmo filamento nas linhas 1 e 2: R$ 89,00/kg e R$ 104,00/kg. Se lançar assim, vale o maior, R$ 104,00/kg.')
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Lista lançada' })
  expect((await repo.filaments.list()).find((f) => f.type === 'ABS')).toMatchObject({ pricePaidCents: 10400, spoolWeightG: 1000 })
})

test('IA5: amostra editada numa linha espelha nas outras do mesmo filamento novo e anuncia', async () => {
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 89\n1 ABS vermelho 1kg Outra 89')
  fireEvent.change(within(row(1)).getByLabelText('Amostra da linha 1'), { target: { value: '#123456' } })
  expect(within(row(2)).getByLabelText('Amostra da linha 2')).toHaveValue('#123456')
  expect(sp(document.body.textContent)).toContain('Amostra aplicada às linhas 1 e 2.')
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Lista lançada' })
  expect((await repo.filaments.list()).find((f) => f.type === 'ABS')?.colorHex).toBe('#123456')
})

test('IA5: linha "não entendi" e linha sem preço ficam fora do grupo', async () => {
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 89\n1 ABS vermelho 1kg Outra\nzzzz qqq')
  expect(screen.queryByText(/^Preços diferentes/)).toBeNull()
})

test('IA5: "Ir para a próxima" leva ao Preço da linha em conflito', async () => {
  renderScreen()
  await paste('2 ABS vermelho 1kg Outra 89\n1 ABS vermelho 1kg Outra 95')
  await userEvent.click(screen.getByRole('button', { name: 'Ir para a próxima' }))
  expect(priceOf(1)).toHaveFocus()
})
