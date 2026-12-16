import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getDeviceLocation } from '../db/deviceLocation'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { ChevronLeftIcon } from '../ui/icons'
import { previewTableCols } from '../ui/rowParts'
import { EmptyState, errorCls, h1Cls, h2Cls, surfaceCls } from '../ui/layout'
import { clearDraft, loadDraft, saveDraft } from './importDraft'
import { parseStockList, type StockColumn } from './importList'
import {
  applyGroupPrice, appendRows as appendPreviewRows, autoPickedNotice, renumberRows, buildPreviewRows, hasOpenDoubt, hintsFromFilaments, lineList, mirrorColor, needsAttention, nextRowKey, previewSummary, priceChange,
  priceConflictNotice, priceConflicts, reparseRow, rowErrors, unifyColors,
  type PreviewContext, type PreviewRow, type PriceGroup, type StockImportLine,
} from './importPreview'
import { launchStockImport, newBatchId, type StockImportResult } from './importService'
import { findRepeatedBatch, repeatNotice } from './importRepeat'
import { ImportPreviewRow } from './ImportPreviewRow'
import { usableLocationId } from './stock'
import { useStock } from './useStock'

const COLUMN_NAMES: Partial<Record<StockColumn, string>> = { brand: 'Marca', type: 'Tipo', color: 'Cor', hex: 'Amostra', weight: 'Peso', price: 'Preço', qty: 'Qtd' }
const TABLE_MIN_WIDTH = 896

const MSG_NOTHING = 'Não achei nenhuma compra nesse texto. Diga pelo menos o tipo do filamento, como PETG ou PLA.'
const MODE_LINK =
  `${secondaryButtonCls} aria-[current=page]:border-orange-600 aria-[current=page]:bg-orange-50 aria-[current=page]:text-zinc-950 dark:aria-[current=page]:border-orange-300 dark:aria-[current=page]:bg-orange-950 dark:aria-[current=page]:text-zinc-100`

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const countLines = (text: string) => text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '').length

function headerNoteOf(header: 'detected' | 'assumed' | null, columns: StockColumn[]): string {
  if (!header) return ''
  const names = columns.map((c) => COLUMN_NAMES[c]).filter(Boolean).join(', ')
  if (header === 'detected') return `Colunas lidas: ${names}.`
  return `Sem cabeçalho: li na ordem ${names}.`
}

/** Largura do contêiner da prévia: a tabela só aparece a partir de 896 px (nela, nenhuma linha fica compacta). */
function useTableWidth(ref: RefObject<HTMLElement | null>, active: boolean): boolean {
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!active || !el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= TABLE_MIN_WIDTH))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref, active])
  return wide
}

export function StockImportScreen() {
  const stock = useStock()
  const textMode = useSearchParams()[0].get('modo') === 'texto'
  const deviceLocationId = useLiveQuery(() => getDeviceLocation(), [])
  const pasteId = useId()
  const helpId = useId()
  const [draft] = useState(loadDraft)
  const [text, setText] = useState(draft && draft.rows.length === 0 ? draft.text : '')
  const [pastedText, setPastedText] = useState(draft && draft.rows.length > 0 ? draft.text : '')
  const [rows, setRows] = useState<PreviewRow[]>(draft?.rows ?? [])
  const [batchId, setBatchId] = useState(draft?.batchId ?? newBatchId())
  const [headerNote, setHeaderNote] = useState(draft?.headerNote ?? '')
  const [pasteOpen, setPasteOpen] = useState(false)
  const [filter, setFilter] = useState<'todas' | 'conferir'>('todas')
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [bulkLocation, setBulkLocation] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState('')
  const [result, setResult] = useState<StockImportResult | null>(null)
  const [announce, setAnnounce] = useState('')
  const [nothingRead, setNothingRead] = useState(false)
  const launchingRef = useRef(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const resultRef = useRef<HTMLHeadingElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const nothingRef = useRef<HTMLParagraphElement>(null)
  const focusRowKey = useRef<string | null>(null)
  const previewRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const pasteRef = useRef<HTMLTextAreaElement>(null)
  const focusTitle = useRef(false)
  const focusAfterRemove = useRef<number | null>(null)
  const focusPrice = useRef<string | null>(null)
  const previewShown = rows.length > 0
  const tableWidth = useTableWidth(previewRef, previewShown)

  const filaments = stock?.filaments ?? []
  const places = (stock?.locations ?? []).filter((l) => !l.archived)
  const repeated = stock ? findRepeatedBatch(rows, stock.views.map((v) => v.spool), filaments, batchId) : null
  const defaultLocationId = (stock ? usableLocationId(stock.locations, deviceLocationId) : null) ?? places[0]?.id ?? ''
  const ctx: PreviewContext = { filaments, defaultLocationId, preselectConferir: true }

  // Com a prévia na tela, a barra fixa cobre o campo focado: reserva a altura dela na rolagem.
  useEffect(() => {
    if (!previewShown || result) return
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 768px)') : null
    const apply = () => { document.documentElement.style.scrollPaddingBottom = mq?.matches ? '100px' : '220px' }
    apply()
    mq?.addEventListener?.('change', apply)
    return () => {
      mq?.removeEventListener?.('change', apply)
      document.documentElement.style.scrollPaddingBottom = ''
    }
  }, [previewShown, result])

  // Rascunho só na aba; nada vai ao banco antes do "Lançar".
  useEffect(() => {
    if (result) return
    if (rows.length > 0) saveDraft({ text: pastedText, rows, batchId, headerNote })
    else if (text.trim()) saveDraft({ text, rows: [], batchId, headerNote: '' })
    else clearDraft()
  }, [rows, pastedText, text, batchId, headerNote, result])

  useEffect(() => {
    if (!focusTitle.current) return
    focusTitle.current = false
    titleRef.current?.focus()
  })
  useEffect(() => {
    const key = focusPrice.current
    if (key === null) return
    focusPrice.current = null
    const price = listRef.current?.querySelector<HTMLElement>(`[data-row-key="${key}"] input[aria-label^="Preço pago"]`)
    if (price) price.focus()
    else titleRef.current?.focus()
  })
  useEffect(() => {
    if (result) resultRef.current?.focus()
  }, [result])
  useEffect(() => {
    if (launchError) errorRef.current?.focus()
  }, [launchError])
  useEffect(() => {
    if (nothingRead) nothingRef.current?.focus()
  }, [nothingRead])
  useEffect(() => {
    const key = focusRowKey.current
    if (!key) return
    focusRowKey.current = null
    listRef.current?.querySelector<HTMLElement>(`[data-row-key="${key}"] input, [data-row-key="${key}"] select`)?.focus()
  }, [rows])
  useEffect(() => {
    const index = focusAfterRemove.current
    if (index === null) return
    focusAfterRemove.current = null
    const buttons = listRef.current?.querySelectorAll<HTMLElement>('[data-remove]')
    if (buttons && buttons.length) buttons[Math.min(index, buttons.length - 1)].focus()
    else (titleRef.current ?? pasteRef.current)?.focus()
  }, [rows.length])

  /** Ponto de entrada da prévia: qualquer fonte (lista agora, IA depois) entrega StockImportLine. */
  const appendRows = useCallback(
    (lines: StockImportLine[], source: 'lista' | 'ia') => {
      setRows((prev) => unifyColors(appendPreviewRows(prev, buildPreviewRows(lines, { ...ctx, source }, nextRowKey(prev)))))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filaments, defaultLocationId],
  )

  const readList = () => {
    const parsed = parseStockList(text, hintsFromFilaments(filaments))
    if (!parsed.lines.length) {
      setNothingRead(true)
      return
    }
    setNothingRead(false)
    appendRows(parsed.lines, 'lista')
    setHeaderNote(headerNoteOf(parsed.header, parsed.columns))
    setPastedText((prev) => (rows.length > 0 && prev ? `${prev}\n${text}` : text))
    setText('')
    setPasteOpen(false)
    setFilter('todas')
    focusTitle.current = true
  }

  const reparse = (row: PreviewRow) => {
    const next = reparseRow(row, row.raw, { ...ctx, preselectConferir: true }, nextRowKey(rows))
    setRows((rs) => renumberRows(rs.flatMap((r) => (r.key === row.key ? next : [r]))))
    if (next.length > 1) {
      setAnnounce(`Linha ${row.lineNo} lida: ${next.length} compras.`)
      focusRowKey.current = next[0].key
    }
  }
  const index = priceConflicts(rows, filaments)
  const needs = (r: PreviewRow) => needsAttention(r, index.conflictKeys)
  const patchRow = (key: string, next: PreviewRow) => {
    const old = rows.find((r) => r.key === key)
    if (old && old.choice === 'new' && next.choice === 'new' && old.newFilament.colorHex !== next.newFilament.colorHex) {
      const m = mirrorColor(rows.map((r) => (r.key === key ? next : r)), key, next.newFilament.colorHex)
      if (m.lineNos.length > 1) {
        setRows(m.rows)
        setAnnounce(`Amostra aplicada às linhas ${lineList(m.lineNos)}.`)
        return
      }
    }
    setRows((rs) => rs.map((r) => (r.key === key ? next : r)))
  }
  const applyPrice = (group: PriceGroup, source: PreviewRow) => {
    const done = applyGroupPrice(rows, group, source)
    setRows(done.rows)
    setOpened((s) => new Set([...s, ...group.rows.map((r) => r.key)]))
    setAnnounce(done.status)
    focusPrice.current = source.key
  }
  const shown = filter === 'conferir' ? rows.filter(needs) : rows
  const removeRow = (key: string) => {
    const idx = shown.findIndex((r) => r.key === key)
    const gone = rows.find((r) => r.key === key)
    focusAfterRemove.current = idx
    setRows((rs) => rs.filter((r) => r.key !== key))
    if (gone) setAnnounce(`Linha ${gone.lineNo} removida.`)
  }

  const summary = previewSummary(rows)
  const attention = rows.filter(needs)
  const conflictedReady = rows.filter((r) => index.conflictKeys.has(r.key) && rowErrors(r).length === 0 && !hasOpenDoubt(r) && !(r.autoPicked && r.status === 'conferir')).length
  const toCheck = attention.filter((r) => r.status !== 'nao-entendi').length
  const fieldErrors = rows.reduce((s, r) => (r.status === 'nao-entendi' ? s : s + rowErrors(r).filter((m) => m !== 'Escolha o filamento.').length), 0)
  const blockers = [
    summary.conferir > 0 ? `Falta conferir ${plural(summary.conferir, 'linha', 'linhas')}` : '',
    fieldErrors > 0 ? `Corrija ${plural(fieldErrors, 'campo', 'campos')}` : '',
    summary.naoEntendi > 0 ? `Resolva ${plural(summary.naoEntendi, 'linha não entendida', 'linhas não entendidas')}` : '',
  ].filter(Boolean)
  const totalSpools = summary.totalSpools
  const spoolsLabel = plural(totalSpools, 'carretel', 'carretéis')
  const summaryParts = [
    summary.ready - summary.autoPicked - conflictedReady > 0 ? plural(summary.ready - summary.autoPicked - conflictedReady, 'pronta', 'prontas') : '',
    toCheck > 0 ? `${toCheck} para conferir` : '',
    summary.naoEntendi > 0 ? plural(summary.naoEntendi, 'não entendida', 'não entendidas') : '',
  ].filter(Boolean)

  const launch = async () => {
    if (launchingRef.current || blockers.length > 0 || rows.length === 0) return
    launchingRef.current = true
    setLaunching(true)
    setLaunchError('')
    try {
      const res = await launchStockImport(batchId, rows, filaments)
      clearDraft()
      setResult(res)
      setRows([])
      setPastedText('')
      setText('')
    } catch {
      setLaunchError('Não deu para lançar. Nada foi gravado. Tente de novo.')
    } finally {
      launchingRef.current = false
      setLaunching(false)
    }
  }

  const reset = () => {
    clearDraft()
    setRows([])
    setPastedText('')
    setText('')
    setHeaderNote('')
    setOpened(new Set())
    setFilter('todas')
    setConfirmDiscard(false)
    setLaunchError('')
    setResult(null)
    setBatchId(newBatchId())
  }

  const goNext = () => {
    const items = Array.from(listRef.current?.children ?? []) as HTMLElement[]
    const active = document.activeElement
    const start = items.findIndex((li) => li.contains(active))
    for (let step = 1; step <= items.length; step++) {
      const i = (start + step + items.length) % items.length
      if (needs(shown[i])) {
        const r = shown[i]
        const el = items[i]
        const onlyPrice = index.conflictKeys.has(r.key) && rowErrors(r).length === 0 && !hasOpenDoubt(r) && !(r.status === 'conferir' && (r.choice === null || r.autoPicked))
        const target =
          el.querySelector<HTMLElement>('[data-uncertain]') ||
          (onlyPrice && el.querySelector<HTMLElement>('input[aria-label^="Preço pago"]')) ||
          el.querySelector<HTMLElement>('select, input, textarea')
        target?.focus()
        el.scrollIntoView?.({ block: 'center' })
        return
      }
    }
  }

  const applyBulk = () => {
    const id = bulkLocation ?? defaultLocationId
    const name = places.find((l) => l.id === id)?.name ?? ''
    setRows((rs) => rs.map((r) => ({ ...r, locationId: id })))
    setAnnounce(`Local ${name} aplicado a ${plural(rows.length, 'linha', 'linhas')}.`)
  }

  const discardUnread = () => {
    const bad = rows.filter((r) => r.status === 'nao-entendi').length
    setRows((rs) => rs.filter((r) => r.status !== 'nao-entendi'))
    setAnnounce(`${plural(bad, 'linha descartada', 'linhas descartadas')}.`)
  }

  const backLink = (
    <Link to="/estoque" className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
      <ChevronLeftIcon size={18} stroke={2} />
      Estoque
    </Link>
  )

  const title = textMode ? 'Lançar por texto' : 'Lançar lista'

  if (result) {
    const range = result.firstCode && result.lastCode ? (result.firstCode === result.lastCode ? ` (${result.firstCode})` : ` (${result.firstCode} a ${result.lastCode})`) : ''
    const parts = [`${plural(result.spoolsCreated, 'carretel criado', 'carretéis criados')}${range}`]
    if (result.filamentsCreated > 0) parts.push(plural(result.filamentsCreated, 'filamento novo', 'filamentos novos'))
    if (result.pricesUpdated > 0) parts.push(plural(result.pricesUpdated, 'preço atualizado', 'preços atualizados'))
    return (
      <div className="space-y-4">
        {backLink}
        <h1 className={h1Cls}>{title}</h1>
        <section className={`space-y-3 p-4 ${surfaceCls}`}>
          <h2 ref={resultRef} tabIndex={-1} className={`${h2Cls} outline-none`}>{textMode ? 'Compras lançadas' : 'Lista lançada'}</h2>
          <p className="num m-0">{parts.join(' · ')}</p>
          <div className="flex flex-wrap gap-2">
            <Link to="/estoque" className={buttonCls}>Ver estoque</Link>
            <button type="button" className={secondaryButtonCls} onClick={reset}>{textMode ? 'Lançar mais compras' : 'Lançar outra lista'}</button>
          </div>
        </section>
      </div>
    )
  }

  const pasteBlock = !previewShown || pasteOpen
  const pastedLines = countLines(pastedText)

  return (
    <div className={`space-y-4 ${previewShown ? 'pb-40 md:pb-4' : ''}`}>
      {backLink}
      <h1 className={h1Cls}>{title}</h1>

      <section aria-label={textMode ? 'Escrever as compras' : 'Colar a lista'} className={`space-y-3 p-4 ${surfaceCls}`}>
        {pasteBlock ? (
          <>
            <nav aria-label="Modo de leitura" className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-zinc-500">Ler como:</span>
              <Link replace to="/estoque/lancar?modo=texto" className={MODE_LINK} aria-current={textMode ? 'page' : undefined}>Texto</Link>
              <Link replace to="/estoque/lancar" className={MODE_LINK} aria-current={textMode ? undefined : 'page'}>Lista</Link>
            </nav>
            <label htmlFor={pasteId} className="block text-[13px] font-medium text-zinc-500">{textMode ? 'Escreva o que comprou' : 'Cole a planilha ou a lista'}</label>
            <textarea
              ref={pasteRef}
              id={pasteId}
              rows={textMode ? 6 : 10}
              aria-describedby={helpId}
              placeholder={textMode ? 'Ex.: comprei 3 carretéis de PETG preto 1 kg da Voolt por R$ 89' : undefined}
              className={textMode ? `${inputCls} min-h-[9.5rem] max-w-[70ch] font-sans text-base` : `${inputCls} num min-h-[15rem] font-mono text-sm`}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setNothingRead(false)
              }}
            />
            <p id={helpId} className="m-0 max-w-[75ch] text-[12.5px] text-zinc-500">
              {textMode
                ? 'Escreva do seu jeito: uma ou várias compras por linha, como “PETG azul 1kg x4 R$ 95 cada e 2 PLA branco R$ 79”. Se eu ficar em dúvida, a linha fica para conferir. Nada é gravado antes do Lançar.'
                : 'Uma compra por linha, como 3 PETG preto 1kg Voolt 89. Também aceita colunas separadas por tabulação ou ponto e vírgula: Marca;Tipo;Cor;Peso;Preço;Qtd.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonCls} disabled={!text.trim() || !stock} onClick={readList}>
                {previewShown ? 'Ler e adicionar' : textMode ? 'Ler texto' : 'Ler lista'}
              </button>
              {previewShown && <button type="button" className={secondaryButtonCls} onClick={() => { setText(''); setNothingRead(false); setPasteOpen(false) }}>Cancelar</button>}
            </div>
            {nothingRead && <p ref={nothingRef} role="alert" tabIndex={-1} className={`m-0 outline-none ${errorCls}`}>{MSG_NOTHING}</p>}
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="num m-0">{textMode ? 'Texto lido' : 'Texto colado'} · {plural(pastedLines, 'linha', 'linhas')}</p>
            <button type="button" className={secondaryButtonCls} onClick={() => { setPasteOpen(true); setTimeout(() => pasteRef.current?.focus(), 0) }}>{textMode ? 'Escrever mais' : 'Colar mais linhas'}</button>
          </div>
        )}
        {headerNote && previewShown && <p className="m-0 text-[12.5px] text-zinc-500">{headerNote}</p>}
      </section>

      <p role="status" className="sr-only">{announce}</p>

      {!previewShown && pastedText !== '' && <EmptyState>Nenhuma linha na prévia. Cole a lista de novo.</EmptyState>}

      {previewShown && (
        <section ref={previewRef} aria-label="Prévia" className="@container space-y-3">
          <div>
            <h2 ref={titleRef} tabIndex={-1} className={`${h2Cls} outline-none`}>Prévia · {plural(rows.length, 'linha', 'linhas')}</h2>
            <p className="num m-0 text-[13px] text-zinc-500">{summaryParts.join(' · ')}</p>
          </div>

          <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
            <label className="min-w-0 flex-1 space-y-1 @2xl:max-w-56">
              <span className="text-[13px] font-medium text-zinc-500">Local de todas</span>
              <select className={inputCls} value={bulkLocation ?? defaultLocationId} onChange={(e) => setBulkLocation(e.target.value)}>
                {places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <button type="button" className={secondaryButtonCls} onClick={applyBulk}>Aplicar a todas</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-medium text-zinc-500">Mostrar:</span>
            <button type="button" aria-pressed={filter === 'todas'} className={`${secondaryButtonCls} aria-pressed:border-orange-600 aria-pressed:bg-orange-50 aria-pressed:text-zinc-950 dark:aria-pressed:border-orange-300 dark:aria-pressed:bg-orange-950 dark:aria-pressed:text-zinc-100`} onClick={() => setFilter('todas')}>Todas</button>
            <button type="button" aria-pressed={filter === 'conferir'} className={`${secondaryButtonCls} aria-pressed:border-orange-600 aria-pressed:bg-orange-50 aria-pressed:text-zinc-950 dark:aria-pressed:border-orange-300 dark:aria-pressed:bg-orange-950 dark:aria-pressed:text-zinc-100`} onClick={() => setFilter('conferir')}>Para conferir ({attention.length})</button>
            <button type="button" className={secondaryButtonCls} disabled={attention.length === 0} onClick={goNext}>Ir para a próxima</button>
            {summary.naoEntendi >= 2 && <button type="button" className={secondaryButtonCls} onClick={discardUnread}>Descartar as não entendidas ({summary.naoEntendi})</button>}
          </div>

          {shown.length === 0 && <EmptyState>Nada para conferir.</EmptyState>}
          <div aria-hidden className={`mb-1 hidden gap-x-3 px-4 text-[13px] text-zinc-500 @4xl:grid ${previewTableCols}`}>
            {['', 'Filamento', 'Qtd.', 'Peso (g)', 'Preço (R$)', 'Local', ''].map((h, i) => <span key={i}>{h}</span>)}
          </div>
          <fieldset disabled={launching} className="m-0 min-w-0 border-0 p-0">
            <ul
              ref={listRef}
              aria-label="Prévia da lista"
              className="m-0 list-none divide-y divide-zinc-300 rounded-xl border border-zinc-300 bg-white p-0 dark:divide-zinc-700 dark:border-zinc-700 dark:bg-zinc-900"
            >
              {shown.map((r) => (
                <ImportPreviewRow
                  key={r.key}
                  row={r}
                  filaments={filaments}
                  places={places}
                  index={index}
                  compact={!tableWidth && r.status === 'existe' && !r.autoPicked && !hasOpenDoubt(r) && !opened.has(r.key) && !index.conflictKeys.has(r.key) && rowErrors(r).length === 0 && !priceChange(r, filaments, index)}
                  onChange={(next) => patchRow(r.key, next)}
                  onRemove={() => removeRow(r.key)}
                  onOpen={() => setOpened((s) => new Set(s).add(r.key))}
                  onDoubtsCleared={(n) => setAnnounce(`Linha ${n} conferida.`)}
                  onReparse={reparse}
                  onApplyPrice={applyPrice}
                />
              ))}
            </ul>
          </fieldset>

          <div className="flex flex-wrap items-center gap-2">
            {confirmDiscard ? (
              <>
                <span>{rows.length === 1 ? 'Descartar a linha?' : `Descartar as ${rows.length} linhas?`}</span>
                <button type="button" className={secondaryButtonCls} onClick={reset}>Sim, descartar</button>
                <button type="button" className={secondaryButtonCls} onClick={() => setConfirmDiscard(false)}>Voltar</button>
              </>
            ) : (
              <button type="button" className={secondaryButtonCls} onClick={() => setConfirmDiscard(true)}>Descartar lista</button>
            )}
          </div>

          <div className="fixed inset-x-0 bottom-[calc(54px+env(safe-area-inset-bottom))] z-[9] border-t border-zinc-300 bg-white px-4 py-3 md:sticky md:inset-x-auto md:bottom-0 md:rounded-xl md:border dark:border-zinc-700 dark:bg-zinc-900">
            <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-4 gap-y-2">
              <div role="status" className="min-w-0 flex-1 basis-48 text-[13px]">
                {launching ? (
                  <p className="m-0">Lançando…</p>
                ) : blockers.length > 0 ? (
                  <p className="m-0 font-medium">{blockers.join(' · ')}</p>
                ) : (
                  <p className="num m-0">{plural(totalSpools, 'carretel pronto', 'carretéis prontos')} para lançar.</p>
                )}
                {summary.autoPicked > 0 && <p className="m-0 mt-0.5 text-amber-900 dark:text-amber-200">{autoPickedNotice(summary.autoPicked)}</p>}
                {index.conflicts.length > 0 && <p className="m-0 mt-0.5 text-amber-900 dark:text-amber-200">{priceConflictNotice(index.conflicts.length)}</p>}
                {repeated && <p data-testid="repeat-notice" className="m-0 mt-0.5 font-medium text-amber-900 dark:text-amber-200">{repeatNotice(repeated)}</p>}
              </div>
              {launchError && <p ref={errorRef} tabIndex={-1} className={`m-0 w-full outline-none ${errorCls}`}>{launchError}</p>}
              <button type="button" className={`${buttonCls} max-sm:w-full`} disabled={blockers.length > 0 || launching} onClick={() => void launch()}>
                {launching ? 'Lançando…' : launchError ? 'Tentar de novo' : repeated ? `Lançar ${spoolsLabel} mesmo assim` : `Lançar ${spoolsLabel}`}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

