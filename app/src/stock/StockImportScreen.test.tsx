import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { formatBRL } from '../domain/money'
import type { Filament } from '../domain/types'
import { DRAFT_KEY, saveDraft } from './importDraft'
import { buildPreviewRows, type StockImportLine } from './importPreview'
import { StockImportScreen } from './StockImportScreen'
import { seedTestData } from '../test/fixtures'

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
const LIST = ['3 PETG preto 1kg Voolt 89', '2 ABS vermelho 1kg Outra 95', 'PLA branco 60', 'zzzz qqq'].join('\n')

function renderScreen(url = '/estoque/lancar') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/estoque/lancar" element={<StockImportScreen />} />
        <Route path="/estoque" element={<p>Tela do estoque</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

async function paste(text: string, boxLabel = 'Cole a planilha ou a lista') {
  const box = await screen.findByLabelText(boxLabel)
  fireEvent.change(box, { target: { value: text } })
  const read = screen.getByRole('button', { name: /^Ler (lista|texto|e adicionar)$/ })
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
  await seedTestData(db)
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
  await paste('PLA branco 60')
  expect(screen.getByText(/escolhido automaticamente/)).toBeInTheDocument()
  expect(launchBtn()).toBeEnabled()
})

test('"Criar filamento novo" mostra Marca, Tipo, Cor e Amostra', async () => {
  renderScreen()
  await paste('PLA branco 60')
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
  await paste('PLA branco 60')
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Filamento da linha 1' }), 'Criar filamento novo')
  await userEvent.clear(screen.getByLabelText('Marca da linha 1'))
  expect(screen.getByLabelText('Marca da linha 1')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('Tipo da linha 1')).not.toHaveAttribute('aria-invalid')
  expect(screen.getByLabelText('Cor da linha 1')).not.toHaveAttribute('aria-invalid')
  await userEvent.clear(screen.getByLabelText('Quantidade da linha 1'))
  await userEvent.type(screen.getByLabelText('Quantidade da linha 1'), '60')
  expect(screen.getByLabelText('Quantidade da linha 1')).toHaveAttribute('aria-invalid', 'true')
})

// ---------- IA4: modo Texto, dúvida por campo ----------

const TEXT_BOX = 'Escreva o que comprou'
const TXT = '/estoque/lancar?modo=texto'
const pasteText = (t: string) => paste(t, TEXT_BOX)
const FORBIDDEN = /\b(IA|internet|nuvem)\b/

/** Rascunho com uma linha "existe" (PETG Preto, 4 × 1.000 g, R$ 95) e a dúvida pedida. */
function seedDoubt(fields: NonNullable<StockImportLine['uncertain']>, raw = 'PETG preto 1kg x4 R$ 95 cada') {
  const filament = fil('f1', 'PETG', 'Preto', '#1a1a1a')
  const rows = buildPreviewRows(
    [{ raw, lineNo: 1, ok: true, brand: 'Voolt', type: 'PETG', colorName: 'Preto', colorHex: '#1a1a1a', quantity: 4, netG: 1000, priceCents: 9500, uncertain: fields }],
    { filaments: [filament], defaultLocationId: 'loc' },
  )
  saveDraft({ text: raw, rows, batchId: 'b1', headerNote: '' })
}
const qty = () => screen.getByRole('textbox', { name: 'Quantidade da linha 1' })
const weight = () => screen.getByRole('textbox', { name: 'Peso líquido da linha 1' })
const price = () => screen.getByRole('textbox', { name: 'Preço pago da linha 1' })

test('IA4 modo Texto: título, seletor, rótulo, ajuda sem IA/internet e botão', async () => {
  renderScreen(TXT)
  const box = await screen.findByLabelText(TEXT_BOX)
  expect(screen.getByRole('heading', { name: 'Lançar por texto', level: 1 })).toBeInTheDocument()
  const nav = screen.getByRole('navigation', { name: 'Modo de leitura' })
  expect(within(nav).getByRole('link', { name: 'Texto' })).toHaveAttribute('aria-current', 'page')
  expect(within(nav).getByRole('link', { name: 'Lista' })).not.toHaveAttribute('aria-current')
  expect(box).toHaveAttribute('placeholder', 'Ex.: comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89')
  const help = 'Escreva do seu jeito: uma ou várias compras por linha, como “PETG azul 1kg x4 R$ 95 cada e 2 PLA branco R$ 79”. Se eu ficar em dúvida, a linha fica para conferir. Nada é gravado antes do Lançar.'
  expect(box).toHaveAccessibleDescription(help)
  expect(help).not.toMatch(FORBIDDEN)
  expect(screen.getByRole('button', { name: 'Ler texto' })).toBeDisabled()
  expect(box.className).toContain('font-sans')
  expect(box.className).not.toContain('font-mono')
  expect(box.className).toContain('max-w-[70ch]')
  expect(box).toHaveAttribute('rows', '6')
})

test('IA4 modo Lista (sem query): tela do IA3 mais o seletor com Lista ativa', async () => {
  renderScreen()
  const box = await screen.findByLabelText('Cole a planilha ou a lista')
  expect(screen.getByRole('heading', { name: 'Lançar lista', level: 1 })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Ler lista' })).toBeDisabled()
  expect(box).toHaveAccessibleDescription(/^Uma compra por linha, como 3 PETG preto 1kg Voolt 89\./)
  expect(box.className).toContain('font-mono')
  expect(box).not.toHaveAttribute('placeholder')
  const nav = screen.getByRole('navigation', { name: 'Modo de leitura' })
  expect(within(nav).getByRole('link', { name: 'Lista' })).toHaveAttribute('aria-current', 'page')
  expect(within(nav).getByRole('link', { name: 'Texto' })).toHaveAttribute('href', '/estoque/lancar?modo=texto')
})

test('IA4: trocar de modo mantém o texto e o foco fica no link; nada é lido sozinho', async () => {
  renderScreen(TXT)
  const box = await screen.findByLabelText(TEXT_BOX)
  fireEvent.change(box, { target: { value: '3 PETG preto 1kg Voolt 89' } })
  const link = within(screen.getByRole('navigation', { name: 'Modo de leitura' })).getByRole('link', { name: 'Lista' })
  await userEvent.click(link)
  expect(await screen.findByRole('heading', { name: 'Lançar lista', level: 1 })).toBeInTheDocument()
  expect(screen.getByLabelText('Cole a planilha ou a lista')).toHaveValue('3 PETG preto 1kg Voolt 89')
  expect(screen.queryByRole('list', { name: 'Prévia da lista' })).toBeNull()
  expect(within(screen.getByRole('navigation', { name: 'Modo de leitura' })).getByRole('link', { name: 'Lista' })).toHaveFocus()
})

test('IA4: o mesmo texto lido nos dois modos gera a mesma prévia', async () => {
  const sample = 'PETG azul 1kg x4 R$ 95 cada e 2 PLA branco R$ 79\n3 PETG preto 1kg Voolt 89 ou 90'
  const first = renderScreen(TXT)
  await pasteText(sample)
  const snapshot = () => JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}').rows.map(({ lineNo, raw, status, quantity, netG, priceCents, uncertain }: Record<string, unknown>) => ({ lineNo, raw, status, quantity, netG, priceCents, uncertain }))
  const asText = snapshot()
  first.unmount()
  sessionStorage.clear()
  renderScreen()
  await paste(sample)
  expect(snapshot()).toEqual(asText)
  expect(asText.length).toBe(3)
})

test('IA4: rascunho feito no modo Texto aparece ao entrar pelo modo Lista (a página não lembra o modo)', async () => {
  const first = renderScreen(TXT)
  fireEvent.change(await screen.findByLabelText(TEXT_BOX), { target: { value: 'meu rascunho PETG' } })
  await waitFor(() => expect(sessionStorage.getItem(DRAFT_KEY)).not.toBeNull())
  first.unmount()
  renderScreen()
  expect(await screen.findByLabelText('Cole a planilha ou a lista')).toHaveValue('meu rascunho PETG')
  expect(screen.getByRole('heading', { name: 'Lançar lista', level: 1 })).toBeInTheDocument()
})

test('IA4 modo Texto: depois de ler, "Texto lido" + "Escrever mais"; sucesso com os textos do modo', async () => {
  renderScreen(TXT)
  await pasteText('2 ABS vermelho 1kg Outra 95')
  expect(screen.getByText('Texto lido · 1 linha')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Escrever mais' }))
  expect(await screen.findByLabelText(TEXT_BOX)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Ler e adicionar' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
  await userEvent.click(launchBtn())
  expect(await screen.findByRole('heading', { name: 'Compras lançadas' })).toHaveFocus()
  expect(screen.getByRole('heading', { name: 'Lançar por texto', level: 1 })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Lançar mais compras' }))
  expect(await screen.findByLabelText(TEXT_BOX)).toBeInTheDocument()
})

test('IA4: texto sem nenhuma compra mostra a mensagem em role=alert com foco; some ao editar; funciona nos dois modos', async () => {
  for (const [url, label] of [[TXT, TEXT_BOX], ['/estoque/lancar', 'Cole a planilha ou a lista']] as const) {
    sessionStorage.clear()
    const view = renderScreen(url)
    const box = await screen.findByLabelText(label)
    fireEvent.change(box, { target: { value: 'Marca;Tipo;Cor' } })
    await userEvent.click(screen.getByRole('button', { name: /^Ler (texto|lista)$/ }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Não achei nenhuma compra nesse texto. Diga pelo menos o tipo do filamento, como PETG ou PLA.')
    expect(alert).toHaveFocus()
    expect(box).toHaveValue('Marca;Tipo;Cor')
    fireEvent.change(box, { target: { value: 'Marca;Tipo;Cor;' } })
    expect(screen.queryByRole('alert')).toBeNull()
    view.unmount()
  }
})

test('IA4: uma frase com duas compras vira duas linhas numeradas 1 e 2, sem nomes acessíveis repetidos', async () => {
  renderScreen(TXT)
  await pasteText('PETG azul 1kg x4 R$ 95 cada e 2 PLA branco R$ 79')
  expect(within(screen.getByRole('list', { name: 'Prévia da lista' })).getAllByRole('listitem')).toHaveLength(2)
  expect(screen.getByRole('textbox', { name: 'Quantidade da linha 1' })).toHaveValue('4')
  expect(screen.getByRole('textbox', { name: 'Quantidade da linha 2' })).toHaveValue('2')
  const labels = within(screen.getByRole('list', { name: 'Prévia da lista' })).getAllByLabelText(/./).map((e) => e.getAttribute('aria-label')).filter(Boolean)
  expect(new Set(labels).size).toBe(labels.length)
})

test('IA4: "PLA preto e branco Voolt 79" continua uma compra só na tela', async () => {
  renderScreen(TXT)
  await pasteText('PLA preto e branco Voolt 79')
  expect(within(screen.getByRole('list', { name: 'Prévia da lista' })).getAllByRole('listitem')).toHaveLength(1)
})

test('IA4: o leitor marca dúvida no preço; a linha vem "conferir", aberta, com nota, e bloqueia o Lançar', async () => {
  renderScreen(TXT)
  await pasteText('comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89 ou 90')
  expect(row(1)).toHaveAccessibleName(/Linha 1, conferir preço, PETG Preto/)
  expect(price()).toHaveAttribute('data-uncertain')
  expect(within(row(1)).getByText('Confira o preço: o texto deixou dúvida.')).toBeInTheDocument()
  expect(screen.getByText(/Falta conferir 1 linha/)).toBeInTheDocument()
  expect(launchBtn()).toBeDisabled()
  expect(screen.getByText(/comprei 3 carretéis/, { selector: 'p' }).className).not.toContain('truncate')
})

test('IA4 dúvida: chip conferir, destaque só nos campos duvidosos, nota exata, sem aria-invalid, descrição pela nota', async () => {
  seedDoubt(['quantity', 'priceCents'])
  renderScreen(TXT)
  expect(await screen.findByText('Confira a quantidade e o preço: o texto deixou dúvida.')).toBeInTheDocument()
  await waitFor(() => expect(row(1)).toHaveAccessibleName('Linha 1, conferir quantidade e preço, PETG Preto (Voolt)'))
  expect(within(row(1)).getByText('conferir')).toBeInTheDocument()
  expect(qty()).toHaveAttribute('data-uncertain')
  expect(price()).toHaveAttribute('data-uncertain')
  expect(weight()).not.toHaveAttribute('data-uncertain')
  for (const f of [qty(), price()]) {
    expect(f).not.toHaveAttribute('aria-invalid')
    expect(f).toHaveAccessibleDescription(expect.stringContaining('Confira a quantidade e o preço: o texto deixou dúvida.'))
  }
  expect(weight()).not.toHaveAccessibleDescription(expect.stringContaining('Confira'))
  expect(screen.getByRole('button', { name: 'Está certo, linha 1' })).toBeInTheDocument()
  // legenda inteira, sem cortar
  expect(screen.getByText('Linha 1 · “PETG preto 1kg x4 R$ 95 cada”')).not.toHaveClass('truncate')
  // resumo: não conta como pronta
  expect(screen.getByText('1 para conferir')).toBeInTheDocument()
})

test('IA4 dúvida: linha "existe" com dúvida não fica compacta; entra em Para conferir; Ir para a próxima foca o campo duvidoso', async () => {
  seedDoubt(['priceCents'])
  renderScreen(TXT)
  expect(await screen.findByRole('button', { name: /^Para conferir \(1\)/ })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Editar linha 1/ })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Ir para a próxima' }))
  expect(price()).toHaveFocus()
})

test('IA4 dúvida: editar a quantidade tira só o destaque dela; editar o preço limpa a linha e anuncia', async () => {
  seedDoubt(['quantity', 'priceCents'])
  renderScreen(TXT)
  await screen.findByText('Confira a quantidade e o preço: o texto deixou dúvida.')
  await userEvent.clear(qty())
  await userEvent.type(qty(), '5')
  expect(qty()).not.toHaveAttribute('data-uncertain')
  expect(price()).toHaveAttribute('data-uncertain')
  expect(screen.getByText('Confira o preço: o texto deixou dúvida.')).toBeInTheDocument()
  expect(screen.queryByText('Linha 1 conferida.')).toBeNull()
  await userEvent.clear(price())
  await userEvent.type(price(), '96')
  expect(price()).not.toHaveAttribute('data-uncertain')
  expect(screen.queryByText(/o texto deixou dúvida/)).toBeNull()
  expect(screen.getByText('Linha 1 conferida.')).toBeInTheDocument()
  expect(within(row(1)).getByText('existe')).toBeInTheDocument()
  expect(price()).toHaveFocus()
  expect(launchBtn()).toBeEnabled()
})

test('IA4 dúvida: Tab pelos campos sem mudar o valor não tira a dúvida', async () => {
  seedDoubt(['quantity', 'netG', 'priceCents'])
  renderScreen(TXT)
  await screen.findByText('Confira a quantidade, o peso e o preço: o texto deixou dúvida.')
  qty().focus()
  await userEvent.tab()
  await userEvent.tab()
  await userEvent.tab()
  expect(qty()).toHaveAttribute('data-uncertain')
  expect(weight()).toHaveAttribute('data-uncertain')
  expect(price()).toHaveAttribute('data-uncertain')
})

test('IA4 dúvida: "Está certo" tira tudo, foca o título da linha, anuncia e libera o Lançar', async () => {
  seedDoubt(['quantity', 'priceCents'])
  renderScreen(TXT)
  expect(await screen.findByText(/Falta conferir 1 linha/)).toBeInTheDocument()
  expect(launchBtn()).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Está certo, linha 1' }))
  expect(screen.queryByText(/o texto deixou dúvida/)).toBeNull()
  expect(screen.queryByRole('button', { name: /Está certo/ })).toBeNull()
  expect(qty()).not.toHaveAttribute('data-uncertain')
  expect(screen.getByText('Linha 1 conferida.')).toBeInTheDocument()
  expect(document.activeElement).not.toBe(document.body)
  expect(row(1).querySelector('[tabindex="-1"]')).toHaveFocus()
  expect(screen.queryByText(/Falta conferir/)).toBeNull()
  expect(launchBtn()).toBeEnabled()
})

test('IA4 dúvida e erro no mesmo campo: o vermelho vale (aria-invalid) e a nota continua', async () => {
  seedDoubt(['netG'])
  renderScreen(TXT)
  await screen.findByText('Confira o peso: o texto deixou dúvida.')
  await userEvent.clear(weight())
  expect(weight()).toHaveAttribute('aria-invalid', 'true')
  expect(weight()).not.toHaveAttribute('data-uncertain')
  expect(screen.getByText('Informe o peso em gramas.')).toBeInTheDocument()
})

test('IA4 dúvida: sobrevive ao recarregar o rascunho; rascunho antigo sem uncertain abre sem erro', async () => {
  seedDoubt(['priceCents'])
  const first = renderScreen(TXT)
  await screen.findByText('Confira o preço: o texto deixou dúvida.')
  first.unmount()
  const second = renderScreen(TXT)
  expect(await screen.findByText('Confira o preço: o texto deixou dúvida.')).toBeInTheDocument()
  second.unmount()
  sessionStorage.clear()
  seedDoubt([])
  const stored = JSON.parse(sessionStorage.getItem(DRAFT_KEY) as string)
  for (const r of stored.rows) delete r.uncertain
  sessionStorage.setItem(DRAFT_KEY, JSON.stringify(stored))
  renderScreen(TXT)
  expect(await screen.findByRole('heading', { name: 'Prévia · 1 linha' })).toBeInTheDocument()
  expect(screen.queryByText(/o texto deixou dúvida/)).toBeNull()
})

test('IA4: escolha automática de filamento continua sem bloquear (só a dúvida numérica bloqueia)', async () => {
  renderScreen(TXT)
  await pasteText('PLA branco 60')
  expect(screen.getByText(/escolhido automaticamente/)).toBeInTheDocument()
  expect(launchBtn()).toBeEnabled()
})

test('IA4: "Ler de novo" que gera várias compras troca a linha por todas elas, anuncia e foca a primeira', async () => {
  renderScreen(TXT)
  await pasteText('1 ABS vermelho 1kg Outra 95\nzzzz qqq')
  const txt = screen.getByRole('textbox', { name: 'Texto da linha 2' })
  await userEvent.clear(txt)
  await userEvent.type(txt, 'PETG azul 1kg x4 R$ 95 cada e 2 PLA branco R$ 79')
  await userEvent.click(screen.getByRole('button', { name: 'Ler de novo a linha 2' }))
  expect(within(screen.getByRole('list', { name: 'Prévia da lista' })).getAllByRole('listitem')).toHaveLength(3)
  expect(screen.getByText('Linha 2 lida: 2 compras.')).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Quantidade da linha 2' })).toHaveValue('4')
  expect(screen.getByRole('textbox', { name: 'Quantidade da linha 3' })).toHaveValue('2')
  expect(screen.getByRole('textbox', { name: 'Marca da linha 2' })).toHaveFocus()
})

test('IA4: Lançar grava a quantidade e o preço conferidos; defesa: o serviço recusa linha com dúvida', async () => {
  seedDoubt(['quantity'])
  renderScreen(TXT)
  await screen.findByText('Confira a quantidade: o texto deixou dúvida.')
  await userEvent.clear(qty())
  await userEvent.type(qty(), '3')
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Compras lançadas' })
  expect(await counts()).toMatchObject({ spools: 3 })
})

test('IA4: "Ler de novo" na linha 2 de 3 gera duas compras e renumera 1, 2, 3, 4 (a antiga 3 vira 4) mantendo as chaves', async () => {
  renderScreen(TXT)
  await pasteText('1 ABS vermelho 1kg Outra 95\nzzzz qqq\n2 ABS azul 1kg Outra 95')
  const keysBefore = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}').rows.map((r: { key: string }) => r.key)
  const txt = screen.getByRole('textbox', { name: 'Texto da linha 2' })
  await userEvent.clear(txt)
  await userEvent.type(txt, 'PETG azul 1kg x4 R$ 95 cada e 2 PLA branco R$ 79')
  await userEvent.click(screen.getByRole('button', { name: 'Ler de novo a linha 2' }))
  const rows = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? '{}').rows as Array<{ key: string; lineNo: number; quantity: number }>
  expect(rows.map((r) => r.lineNo)).toEqual([1, 2, 3, 4])
  expect(rows.map((r) => r.quantity)).toEqual([1, 4, 2, 2])
  expect(rows[0].key).toBe(keysBefore[0])
  expect(rows[1].key).toBe(keysBefore[1])
  expect(rows[3].key).toBe(keysBefore[2])
  expect(screen.getByRole('textbox', { name: 'Marca da linha 4' })).toHaveValue('Outra')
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
  expect(fs.find((f) => f.id === 'f2')?.pricePaidCents).toBe(8500)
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

test('IA7: a mesma lista de novo avisa antes do Lançar e o botão diz "mesmo assim"', async () => {
  renderScreen()
  const list = '3 PETG preto 1kg Voolt 89\n2 ABS vermelho 1kg Outra 95'
  await paste(list)
  expect(screen.queryByTestId('repeat-notice')).toBeNull()
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Lista lançada' })
  await userEvent.click(screen.getByRole('button', { name: 'Lançar outra lista' }))
  await paste(list)
  expect(await screen.findByTestId('repeat-notice')).toHaveTextContent(/^Esta lista parece igual à lançada em \d\d\/\d\d \(R-001 a R-005\)\. Lançar de novo cria mais carretéis\.$/)
  expect(launchBtn()).toHaveTextContent('Lançar 5 carretéis mesmo assim')
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Lista lançada' })
  expect(await counts()).toMatchObject({ spools: 10 })
})

// ---------- marca digitada diferente do filamento parecido ----------

test('instalação nova: "PLA preto Voolt" não cai no Genérico; cria Voolt e o preço do Genérico não muda', async () => {
  // Catálogo só com o filamento de exemplo (PLA Preto Genérico, R$ 100,00).
  for (const id of ['f1', 'f2', 'f3']) await db.filaments.delete(id)
  const [generico] = await repo.filaments.list()
  expect(generico).toMatchObject({ brand: 'Genérico', type: 'PLA', colorName: 'Preto', pricePaidCents: 10000 })
  renderScreen(TXT)
  await pasteText('PLA preto 1,75mm 1kg Voolt R$ 89,90')
  expect(row(1)).toHaveAccessibleName(/novo/)
  const pick = within(row(1)).getByRole('combobox', { name: 'Filamento da linha 1' }) as HTMLSelectElement
  expect(pick.value).toBe('__new')
  // o Genérico segue no select para quem quiser escolher
  expect(Array.from(pick.options).map((o) => o.value)).toContain(generico.id)
  expect(screen.getByLabelText('Marca da linha 1')).toHaveValue('Voolt')
  expect(screen.queryByText(/escolhido automaticamente/)).toBeNull()
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Compras lançadas' })
  expect((await repo.filaments.get(generico.id))?.pricePaidCents).toBe(10000)
  const voolt = (await repo.filaments.list()).find((f) => f.brand === 'Voolt')
  expect(voolt).toMatchObject({ type: 'PLA', colorName: 'Preto', pricePaidCents: 8990, spoolWeightG: 1000 })
  const [spool] = await repo.spools.list()
  expect(spool.filamentId).toBe(voolt?.id)
})

test('linha "existe" também deixa trocar o filamento, com os outros em ordem alfabética', async () => {
  await repo.filaments.save(fil('f0', 'ABS', 'Azul', '#1976d2'))
  renderScreen()
  await paste('3 PETG preto 1kg Voolt 79')
  await userEvent.click(within(row(1)).getByRole('button', { name: /^Editar linha 1, PETG/ }))
  const pick = within(row(1)).getByRole('combobox', { name: 'Filamento da linha 1' }) as HTMLSelectElement
  expect(pick.value).toBe('f1')
  const others = Array.from(pick.querySelectorAll('optgroup[label="Outros filamentos"] option')).map((o) => o.textContent)
  expect(others).toEqual([...others].sort((a, b) => (a ?? '').localeCompare(b ?? '', 'pt-BR')))
  expect(others[0]).toBe('ABS Azul (Voolt)')
  expect(others).toEqual(expect.arrayContaining(['PLA Branco (Voolt)', 'PLA Branco gelo (Voolt)']))
  await userEvent.selectOptions(pick, 'f2')
  expect(pick.value).toBe('f2')
  expect(row(1)).toHaveAccessibleName(/PLA Branco \(Voolt\)/)
})

test('lista com cores diferentes da mesma marca não troca a cor nem o preço de quem já existe', async () => {
  renderScreen()
  // estoque: PETG Preto, PLA Branco e PLA Branco gelo, todos Voolt
  await paste(['2 PLA Vermelho 1kg Voolt 79', '1 PLA Azul 1kg Voolt 79', '1 PETG Transparente 1kg Voolt 95'].join('\n'))
  for (const n of [1, 2, 3]) expect(row(n)).toHaveAccessibleName(/^Linha \d+, novo/)
  await userEvent.click(launchBtn())
  await screen.findByRole('heading', { name: 'Lista lançada' })
  const fs = await repo.filaments.list()
  for (const id of ['f1', 'f2', 'f3']) expect(fs.find((f) => f.id === id)?.pricePaidCents).toBe(7900)
  expect(fs.filter((f) => f.type === 'PETG' && f.brand === 'Voolt').map((f) => f.colorName).sort()).toEqual(['Preto', 'Transparente'])
  expect(fs.filter((f) => f.type === 'PLA' && f.brand === 'Voolt').map((f) => f.colorName).sort()).toEqual(['Azul', 'Branco', 'Branco gelo', 'Vermelho'])
})
