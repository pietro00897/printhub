import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { CalcError } from '../calc/calculateQuote'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { WARNING_LABELS, findWarnings } from '../calc/warnings'
import { STATUS_LABELS, type Agent, type CalcBreakdown, type ItemBreakdown, type ItemImage, type PdfStyle, type Quote, type QuoteItemsBreakdown, type QuoteMaterial } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS, printerNotFoundLabel } from '../parser/types'
import { Field, MoneyInput, NumberInput, TextInput, inputCls, secondaryButtonCls } from '../ui/fields'
import { AlertIcon, ChevronRightIcon, PlusIcon, SlicedIcon, UploadIcon } from '../ui/icons'
import { SlicedPickerDialog } from '../sliced/SlicedPicker'
import { ClientNameField } from '../clients/ClientNameField'
import { rememberQuoteDefaults } from './lastDefaults'
import { applyParsedSlice, buildItemsCalcInput, emptyForm, emptyItem, formFromQuote, reestimate, type ItemForm, type MissingField, type QuoteContext, type QuoteForm } from './form'
import { ImportFilesDialog } from './ImportFilesDialog'
import { IMPORT_ACCEPT, rowFromParsed, type ImportRow } from './importFiles'
import { formatHours } from '../domain/duration'
import { ItemEditor } from './ItemEditor'
import { FAILURE_HELP, LABOR_MINUTES_LABEL, MARGIN_HELP, SHIPPING_HELP } from './helpTexts'
import { ChannelCompare } from './ChannelCompare'
import { DiscountField } from './DiscountField'
import { listFromFinal, roundUpPrice, type RoundMode } from '../calc/pricing'
import { ItemImageField } from './ItemImageField'
import { itemColorHex, itemDisplayName, normalizeQuote, quoteTitle } from './items'
import { MaterialsEditor } from './MaterialsEditor'
import { applyImport, rowsToItems, type ImportMode } from './mergeImport'
import { PricePlate } from './PricePlate'
import { SliceControl } from './SliceControl'
import { useSliceJobs } from './useSliceJobs'
import { useHasAgent } from '../app/agentModeContext'
import { DraftNotice } from '../draft/DraftNotice'
import { useDraft } from '../draft/useDraft'

/** Conjunto de "Um item só": os modelos crus que vão juntos para a mesa e o que já veio exato das linhas fatiadas. */
interface TableSet {
  parts: { file: File; copies: number; name: string }[]
  rows: ImportRow[]
  exactHours: number
  exactMaterials: QuoteMaterial[]
}

export interface EditorState {
  form: QuoteForm
  /** O que a placa mostra: o cálculo atual, ou o snapshot congelado. */
  breakdown: CalcBreakdown | null
  /** Cálculo por item; nulo em orçamento congelado (o snapshot manda). */
  calc: QuoteItemsBreakdown | null
  frozen: boolean
  /** Nada de produção preenchido (nenhum item com tempo ou gramas, nem preço digitado): não há o que salvar ou enviar. */
  empty: boolean
  /** Chame depois de salvar: apaga o rascunho guardado do formulário. */
  clearDraft: () => void
}

const noop = () => {}
/** Quanto tempo a borda de "o arquivo não trouxe" fica antes do fade. */
export const MISSING_HIGHLIGHT_MS = 3000
const PDF_STYLES: { value: PdfStyle; label: string }[] = [
  { value: 'placa', label: 'Placa' },
  { value: 'claro', label: 'Claro' },
  { value: 'vitrine', label: 'Vitrine' },
  { value: 'compacto', label: 'Compacto' },
]
const H2_CLS = 'mb-3 text-base [font-stretch:108%] [font-weight:650]'

export function QuickQuoteEditor({
  ctx,
  initial,
  startFiles,
  onStartFilesConsumed,
  footer,
  actions,
  onDuplicate,
  agents = [],
}: {
  ctx: QuoteContext
  initial?: Quote
  /** Arquivos já baixados para abrir na criação (vindos de "Fatiados recentes"): 1 preenche o item, vários abrem a importação. */
  startFiles?: File[]
  /** Avisa que `startFiles` já foi usado: quem os guarda deve zerá-los (consumo único). */
  onStartFilesConsumed?: () => void
  /** Abaixo do formulário (e da placa, em telas estreitas): comparação de mercado. */
  footer?: (s: EditorState) => ReactNode
  /** Dentro da placa de preço: WhatsApp, PDF, Salvar. */
  actions?: (s: EditorState) => ReactNode
  /** Orçamento congelado: "Duplicar para editar" no aviso. */
  onDuplicate?: () => Promise<void>
  /** Agentes do usuário, para "Fatiar no agente". */
  agents?: Agent[]
}) {
  const frozen = !!initial && initial.status !== 'draft'
  // O formulário é rascunho: trocar de aba e voltar (ou reabrir o app) não perde o que foi digitado.
  const { value: form, setValue: setForm, recovered, clear: clearDraft, discard: discardDraft, reset: resetDraft } = useDraft<QuoteForm>(
    initial ? `quote:${initial.id}` : 'quote:new',
    () => (initial ? formFromQuote(initial) : emptyForm(ctx)),
    { version: initial?.updatedAt },
  )
  const [missing, setMissing] = useState<Record<string, MissingField[]>>({})
  const [parseWarnings, setParseWarnings] = useState<string[]>([])
  const [importing, setImporting] = useState<{ files: File[]; printerId?: string } | null>(null)
  const [modelFiles, setModelFiles] = useState<Record<string, File>>({}) // itemId -> arquivo 3D, só na memória da tela
  const [tables, setTables] = useState<Record<string, TableSet>>({}) // itemId -> conjunto de "um item só" com modelos crus, só na memória
  const [announce, setAnnounce] = useState('')
  const [drag, setDrag] = useState<number | null>(null)
  const dragDepth = useRef(0)
  const descRef = useRef<HTMLDivElement>(null)
  const focusItemId = useRef<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [duplicating, setDuplicating] = useState(false)

  const input = useMemo(() => buildItemsCalcInput(form, ctx), [form, ctx])
  const { breakdown, calc, error } = useMemo(() => {
    if (frozen && initial?.snapshot) return { breakdown: initial.snapshot.breakdown, calc: null, error: null }
    if (!input) return { breakdown: null, calc: null, error: 'Cadastre uma impressora e um canal de venda em Config.' }
    try {
      const calc = calculateQuoteItems(input)
      return { breakdown: calc, calc, error: null }
    } catch (e) {
      return { breakdown: null, calc: null, error: e instanceof CalcError ? e.message : 'Erro no cálculo.' }
    }
  }, [input, frozen, initial])
  const multi = form.items.length > 1
  // Orçamento em branco daria só embalagem + margem (R$ 3,20): a placa pede tempo e gramas em vez de mostrar esse valor.
  const empty =
    !frozen &&
    !!input &&
    input.items.every((it, i) => it.machine.printHours <= 0 && it.machine.materials.every((m) => m.grams <= 0) && form.items[i].unitPriceCents === null)
  const noLabor = !frozen && !empty && !!breakdown && form.items.every((it) => !(it.laborHours > 0))

  // Avisos por item; com 2 ou mais itens, cada aviso diz de qual item é. O prejuízo é do pedido todo.
  const warnings: string[] = []
  if (input && breakdown && !frozen && !empty) {
    input.items.forEach((it, i) => {
      const prefix = multi ? `${itemDisplayName(form.items[i], i)}: ` : ''
      for (const w of findWarnings({ materials: it.machine.materials, printHours: it.machine.printHours }, { ...breakdown, profitCents: 0 })) {
        warnings.push(`${prefix}${WARNING_LABELS[w]}`)
      }
    })
    if (breakdown.profitCents < 0) warnings.push(WARNING_LABELS[breakdown.discountCents ? 'discount-loss' : 'negative-margin'])
  }

  // Congelado: os valores do snapshot. Rascunho: o cálculo ao vivo.
  const itemBreakdowns: (ItemBreakdown | null)[] = form.items.map((it, i) => {
    if (frozen) {
      const s = initial?.snapshot?.items?.find((x) => x.itemId === it.id) ?? initial?.snapshot?.items?.[i]
      return s ? { itemId: it.id, costCents: s.costCents, suggestedUnitCents: s.unitPriceCents, unitPriceCents: s.unitPriceCents, subtotalCents: s.subtotalCents } : null
    }
    return calc?.items[i] ?? null
  })

  // Congelado: a miniatura vem do snapshot; rascunho: do próprio item.
  const shownImages: (ItemImage | null)[] = form.items.map((it, i) => {
    if (!frozen) return it.image
    const url = (initial?.snapshot?.items?.find((x) => x.itemId === it.id) ?? initial?.snapshot?.items?.[i])?.imageDataUrl
    return url ? { dataUrl: url, source: it.image?.source ?? 'upload' } : null
  })
  const anyImage = shownImages.some((im) => !!im)

  const itemsRef = useRef(form.items)
  useEffect(() => {
    itemsRef.current = form.items
  })
  // Modo simples: sem agente na conta, some o que só funciona com ele (fatiados recentes, fatiar no agente).
  const hasAgent = useHasAgent()
  const slices = useSliceJobs(agents, (key, parsed) => {
    // Só aplica se a linha já virou item; senão o resultado fica no estado e entra exato no "Adicionar".
    if (!itemsRef.current.some((it) => it.id === key)) return
    if (tables[key]) applyTable(parsed, key, tables[key])
    else applyParsed(parsed, key)
  })
  const discardPending = () => Object.keys(slices.states).filter((k) => !form.items.some((it) => it.id === k)).forEach(slices.discard)

  const item = form.items[0]
  const update = (patch: Partial<Omit<QuoteForm, 'items'>>) => setForm((f) => ({ ...f, ...patch }))
  const updateItem = (id: string, patch: Partial<ItemForm>) => {
    // Outra impressora: o fatiamento em curso (ou o aviso dele) era da anterior.
    if (patch.printerId !== undefined && patch.printerId !== itemsRef.current.find((it) => it.id === id)?.printerId) slices.discard(id)
    // A impressora escolhida fica: o próximo orçamento (mesmo depois de fechar o app) já começa com ela.
    if (patch.printerId && !frozen) rememberQuoteDefaults({ printerId: patch.printerId })
    const table = tables[id]
    const exact = table && { hours: table.exactHours, materials: table.exactMaterials }
    setForm((f) => {
      // O primeiro item a ganhar imagem religa "Mostrar imagens no PDF" (volta ao automático).
      const firstImage = !!patch.image && !f.items.some((it) => it.image)
      return { ...f, ...(firstImage && { showImages: null }), items: f.items.map((it) => (it.id === id ? { ...it, ...reestimate(it, patch, ctx, exact) } : it)) }
    })
    setMissing((m) => (m[id] ? { ...m, [id]: m[id].filter((field) => !(field in patch)) } : m))
  }
  const addItem = () => {
    const created = emptyItem(ctx)
    // Ao passar de 1 para 2 itens, a descrição (nome do item único) vira o nome do primeiro bloco.
    setForm((f) => {
      const items = f.items.length === 1 && !f.items[0].name.trim() && f.description.trim() ? [{ ...f.items[0], name: f.description }] : f.items
      return { ...f, items: [...items, created] }
    })
    focusItemId.current = created.id
  }
  const removeItem = (id: string) => {
    setForm((f) => ({ ...f, items: f.items.filter((it) => it.id !== id) }))
    setMissing(({ [id]: _gone, ...rest }) => rest)
    setModelFiles(({ [id]: _gone, ...rest }) => rest)
    setTables(({ [id]: _gone, ...rest }) => rest)
    slices.discard(id)
  }

  // O item novo recebe o foco no campo de nome.
  useEffect(() => {
    const id = focusItemId.current
    if (!id) return
    focusItemId.current = null
    const block = listRef.current?.querySelector<HTMLInputElement>(`[data-item-id="${id}"] input:not([type="file"])`)
    ;(block ?? descRef.current?.querySelector<HTMLInputElement>('input'))?.focus()
  }, [form.items])

  function applyParsed(parsed: ParsedSlice, itemId: string) {
    // `missing` depends only on the parsed file and ctx, not on the form, so it is safe to compute outside the updater.
    setForm((prev) => applyParsedSlice(prev, itemId, parsed, ctx).form)
    const blank = emptyForm(ctx)
    const found = applyParsedSlice(blank, blank.items[0].id, parsed, ctx).missing
    setMissing((m) => ({ ...m, [itemId]: found }))
    // A borda some sozinha; o aviso em texto fica, para não perder o que faltou.
    setParseWarnings(found.includes('printerId') ? [...parsed.warnings, printerNotFoundLabel(parsed.printerModel)] : parsed.warnings)
  }

  // Issue #90: a borda amarela marca o que o arquivo não trouxe por alguns segundos e some com fade.
  useEffect(() => {
    if (!Object.values(missing).some((fields) => fields.length)) return
    const t = window.setTimeout(() => setMissing({}), MISSING_HIGHLIGHT_MS)
    return () => window.clearTimeout(t)
  }, [missing])

  /** Exatos das linhas já fatiadas + o resultado da mesa. */
  function applyTable(parsed: ParsedSlice, itemId: string, t: TableSet) {
    const mesa = rowFromParsed(t.rows[0], parsed, ctx)
    const grams = new Map<string, number>()
    for (const m of [...t.exactMaterials, ...mesa.materials]) grams.set(m.filamentId, (grams.get(m.filamentId) ?? 0) + m.grams)
    const materials = [...grams].map(([filamentId, g]) => ({ filamentId, grams: g }))
    const patch: Partial<ItemForm> = { hoursText: formatHours(t.exactHours + mesa.hours), estimated: false }
    if (materials.some((m) => m.grams > 0)) patch.materials = materials
    updateItem(itemId, patch)
    setParseWarnings(parsed.warnings)
  }

  /** "Separar em itens": o conjunto vira um item por linha, como o modo "Itens separados" da importação. */
  function separateTable(itemId: string) {
    const t = tables[itemId]
    const old = form.items.find((it) => it.id === itemId)
    if (!t || !old) return
    slices.discard(itemId)
    // As horas das linhas estimadas vieram da impressora padrão da importação; recalcula sempre pela do
    // conjunto (o item novo pode já nascer com ela como padrão, e aí `reestimate` acharia que nada mudou).
    const created = rowsToItems(t.rows, 'separate', '', ctx).map((n) => ({
      ...n,
      ...reestimate({ ...n, printerId: '' }, { printerId: old.printerId }, ctx),
      quantity: n.quantity * old.quantity,
    }))
    setForm((f) => ({ ...f, items: f.items.flatMap((it) => (it.id === itemId ? created : [it])) }))
    setModelFiles(({ [itemId]: _gone, ...rest }) => ({ ...rest, ...Object.fromEntries(t.rows.filter((r) => r.kind === 'model').map((r) => [r.id, r.file])) }))
    setTables(({ [itemId]: _gone, ...rest }) => rest)
    setAnnounce(`Conjunto separado em ${created.length} ${created.length === 1 ? 'item' : 'itens'}.`)
    focusItemId.current = created[0]?.id ?? null
  }

  const SLICED_EXT = /\.(gcode|gco|gx)$/i

  /** `itemId` só vale para um único arquivo fatiado (preenche aquele item); o resto abre a janela. */
  const startedFiles = useRef(false)
  useEffect(() => {
    if (startedFiles.current || !startFiles?.length || initial) return
    startedFiles.current = true
    onStartFilesConsumed?.()
    void handleFiles(startFiles, startFiles.length === 1 ? form.items[0].id : null, form.items[0].id)
    // só na montagem
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [picker, setPicker] = useState<{ itemId: string | null; originId: string | null } | null>(null)

  async function handleFiles(files: File[], itemId: string | null, originId: string | null = itemId) {
    if (!files.length) return
    setParseWarnings([])
    if (files.length === 1 && itemId) {
      const file = files[0]
      const lower = file.name.toLowerCase()
      if (SLICED_EXT.test(lower) || lower.endsWith('.3mf')) {
        const parsed = await parseSlicedFile(file)
        if (!parsed.warnings.includes('not-sliced') && !parsed.toolChanges) {
          applyParsed(parsed, itemId)
          return
        }
      }
    }
    setImporting({ files, printerId: form.items.find((it) => it.id === originId)?.printerId })
  }

  /** Impressora da importação: a do item de origem, se ainda existir; senão a 1ª. */
  const importPrinter = importing ? (ctx.printers.find((p) => p.id === importing.printerId) ?? ctx.printers[0]) : undefined

  function onImportAdd(rows: ImportRow[], mode: ImportMode, name: string) {
    const resolved = rows.map((r) => {
      const st = slices.states[r.id]
      return st?.status === 'done' ? rowFromParsed(r, st.parsed, ctx) : r
    })
    const valid = resolved.filter((r) => r.kind !== 'error')
    const separate = mode === 'separate' || valid.length === 1
    if (!separate) rows.forEach((r) => slices.discard(r.id)) // um item só: o fatiamento de uma linha não serve
    const { form: next, firstItemId } = applyImport(form, resolved, mode, name, ctx, importPrinter?.id)
    setForm(next)
    // Só o item de um arquivo (itens separados) guarda o arquivo 3D para "Fatiar no agente".
    if (separate) setModelFiles((m) => ({ ...m, ...Object.fromEntries(valid.filter((r) => r.kind === 'model').map((r) => [r.id, r.file])) }))
    else if (firstItemId && valid.some((r) => r.kind === 'model')) {
      const sliced = valid.filter((r) => r.kind === 'sliced')
      const grams = new Map<string, number>()
      for (const r of sliced) for (const m of r.materials) grams.set(m.filamentId, (grams.get(m.filamentId) ?? 0) + m.grams * r.quantity)
      const table: TableSet = {
        parts: valid.filter((r) => r.kind === 'model').map((r) => ({ file: r.file, copies: r.quantity, name: r.name })),
        rows: valid,
        exactHours: sliced.reduce((sum, r) => sum + r.hours * r.quantity, 0),
        exactMaterials: [...grams].map(([filamentId, g]) => ({ filamentId, grams: g })),
      }
      setTables((t) => ({ ...t, [firstItemId]: table }))
    }
    setImporting(null)
    const n = separate ? valid.length : 1
    setAnnounce(n === 1 ? '1 item adicionado.' : `${n} itens adicionados.`)
    focusItemId.current = firstItemId
  }

  const sliceFor = (it: ItemForm) => {
    const printer = ctx.printers.find((p) => p.id === it.printerId)
    const state = slices.states[it.id]
    const table = tables[it.id]
    const file = modelFiles[it.id]
    if (!printer || (!table && !file)) return null
    if (!hasAgent && it.estimated) return null
    // Pronto: o item deixa de ser estimado, mas a mensagem do resultado continua visível.
    if (!it.estimated) return state?.status === 'done' ? { state, blocker: null, onStart: noop, onCancel: noop } : null
    if (table) {
      const parts = table.parts.map(({ file, copies }) => ({ file, copies }))
      return {
        state,
        blocker: slices.blocker(printer, true),
        blockerLink: slices.blockerLink(printer, true),
        onStart: () => void slices.start(it.id, parts, printer),
        onCancel: () => slices.cancel(it.id),
        onSeparate: () => separateTable(it.id),
      }
    }
    return { state, blocker: slices.blocker(printer), blockerLink: slices.blockerLink(printer), onStart: () => void slices.start(it.id, file, printer), onCancel: () => slices.cancel(it.id) }
  }

  const tableFor = (it: ItemForm) => {
    const t = tables[it.id]
    const printer = ctx.printers.find((p) => p.id === it.printerId)
    return t && printer ? { files: t.parts.length, parts: t.parts.map(({ name, copies }) => ({ name, copies })), printerName: printer.name } : null
  }

  // Soltar arquivo fora da coluna (ou sobre a janela) não pode fazer o navegador abrir o arquivo e perder o orçamento.
  useEffect(() => {
    const has = (e: globalThis.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
    const over = (e: globalThis.DragEvent) => {
      if (!has(e)) return
      if (e.dataTransfer && !e.defaultPrevented) e.dataTransfer.dropEffect = 'none'
      e.preventDefault()
    }
    const drop = (e: globalThis.DragEvent) => {
      if (has(e)) e.preventDefault()
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
  const dropHandlers = {
    onDragEnter: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepth.current += 1
      if (!frozen) setDrag(e.dataTransfer.items?.length ?? 0)
    },
    onDragOver: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = frozen ? 'none' : 'copy'
    },
    onDragLeave: (e: DragEvent) => {
      if (!hasFiles(e)) return
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDrag(null)
    },
    onDrop: (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepth.current = 0
      setDrag(null)
      if (frozen) return
      void handleFiles(Array.from(e.dataTransfer.files), multi ? null : item.id, multi ? null : item.id)
    },
  }

  /** "Incluir acabamento" da placa: foca o campo de acabamento (do item, ou do 1º item com vários itens). */
  const focusLabor = () => {
    const field = descRef.current?.closest('fieldset')?.querySelector<HTMLInputElement>(`input[aria-label="${LABOR_MINUTES_LABEL}"]`)
    field?.scrollIntoView?.({ block: 'center' })
    field?.focus()
  }

  /** "Inteiro" / ",90": arredonda para cima o unitário de cada item (antes do desconto). */
  const roundPrices = (mode: RoundMode) => {
    form.items.forEach((it, i) => {
      const b = itemBreakdowns[i]
      const unit = b?.listUnitPriceCents ?? b?.unitPriceCents
      if (unit != null && unit > 0) updateItem(it.id, { unitPriceCents: roundUpPrice(unit, mode) })
    })
  }
  const totalGrams = form.items.reduce((sum, it) => sum + it.quantity * it.materials.reduce((g, m) => g + (m.grams > 0 ? m.grams : 0), 0), 0)

  const state: EditorState = { form, breakdown, calc, frozen, empty, clearDraft }
  const footerNode = footer?.(state)
  const filamentColor = ctx.filaments.find((f) => f.id === item.materials[0]?.filamentId)?.colorHex

  const plateItems = form.items.map((it, i) => ({
    name: itemDisplayName(multi ? it : { name: form.description.trim() || it.name }, i),
    quantity: it.quantity,
    subtotalCents: itemBreakdowns[i]?.subtotalCents ?? (multi ? 0 : (breakdown?.finalPriceCents ?? 0)),
  }))

  const title = initial ? quoteTitle(normalizeQuote(initial)) || 'Orçamento sem descrição' : 'Novo orçamento'
  const statusLine = initial ? STATUS_LABELS[initial.status] : 'Rascunho, ainda não salvo'

  return (
    <div className="grid gap-x-8 gap-y-6 max-md:pb-10 min-[1100px]:grid-cols-[minmax(0,1fr)_372px]">
      <div {...dropHandlers} className="relative min-w-0 min-[1100px]:col-start-1 min-[1100px]:row-start-1">
        {drag !== null && !frozen && (
          <div role="presentation" className="absolute inset-0 z-20 flex items-center justify-center gap-3 rounded-xl border-2 border-dashed border-orange-600 bg-orange-50/90 text-zinc-900 transition-opacity duration-150 motion-reduce:transition-none max-md:hidden dark:border-orange-300 dark:bg-zinc-950/85 dark:text-zinc-100">
            <UploadIcon size={28} stroke={1.6} />
            <strong className="font-semibold">{drag > 1 ? `Solte para importar ${drag} arquivos` : drag === 1 ? 'Solte para importar o arquivo' : 'Solte para importar'}</strong>
          </div>
        )}
        <p aria-live="polite" className="sr-only">{announce}</p>
        {!frozen && (
          <div className="mb-4 empty:hidden">
            <DraftNotice recovered={recovered} onDiscard={discardDraft} />
          </div>
        )}
        <header className="mb-5 flex flex-col gap-1 md:flex-row md:items-baseline md:justify-between md:gap-4">
          <h1 className="text-[26px] leading-[1.1] tracking-[-0.02em] text-balance [font-stretch:112%] [font-weight:680] md:text-[30px]">{title}</h1>
          <div className="flex shrink-0 items-center gap-3">
            <p className="text-[13px] text-zinc-500">{statusLine}</p>
            {!initial && (
              <button
                type="button"
                className="inline-flex min-h-9 items-center rounded-full border border-zinc-300 px-3 text-[13px] font-semibold hover:bg-zinc-900/5 dark:border-zinc-600 dark:hover:bg-white/5"
                onClick={() => {
                  // Limpa tudo; a impressora fica (a última escolhida).
                  Object.keys(slices.states).forEach(slices.discard)
                  setMissing({})
                  setParseWarnings([])
                  setModelFiles({})
                  setTables({})
                  resetDraft(emptyForm(ctx))
                  setAnnounce('Orçamento limpo. A impressora continua a mesma.')
                }}
              >
                Começar outro
              </button>
            )}
          </div>
        </header>

        {frozen && initial && (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-notice px-3 py-2.5 text-sm text-notice-ink"
          >
            <span>Orçamento {STATUS_LABELS[initial.status].toLowerCase()}: valores congelados. Errou algo? Use Duplicar para editar e mandar de novo.</span>
            {onDuplicate && (
              <button
                type="button"
                disabled={duplicating}
                className="rounded-[7px] border border-current px-2.5 py-1 font-medium transition-colors hover:bg-black/5 disabled:opacity-50 dark:hover:bg-white/5"
                onClick={() => {
                  setDuplicating(true)
                  onDuplicate().finally(() => setDuplicating(false))
                }}
              >
                Duplicar para editar
              </button>
            )}
          </div>
        )}

        <fieldset disabled={frozen} className="m-0 min-w-0 border-0 p-0">
          {!multi && (
            <label className="mb-6 flex cursor-pointer items-center gap-3.5 rounded-xl border-[1.5px] border-dashed border-zinc-400 px-4 py-3.5 text-zinc-500 transition-[border-color,background-color] duration-150 focus-within:border-bed-top dark:focus-within:border-orange-300 hover:border-orange-600 hover:bg-orange-600/5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:disabled]:hover:border-zinc-400 has-[:disabled]:hover:bg-transparent">
              <UploadIcon size={28} stroke={1.6} />
              <span>
                <strong className="block font-semibold text-zinc-900 dark:text-zinc-100">Preencher com arquivos</strong>
                <small className="text-[13px]">.gcode, .3mf e .gx trazem tempo e gramas exatos. .stl e .obj recebem uma estimativa.<span className="max-md:hidden"> Ou arraste os arquivos para cá.</span></small>
              </span>
              <input
                type="file"
                multiple
                aria-label="Escolher arquivos"
                accept={IMPORT_ACCEPT}
                className="sr-only"
                onChange={(e) => {
                  const picked = Array.from(e.target.files ?? [])
                  e.target.value = ''
                  void handleFiles(picked, item.id)
                }}
              />
            </label>
          )}
          {!multi && hasAgent && (
            <div className="-mt-4 mb-6 flex flex-wrap items-center gap-x-2 text-[13.5px] text-zinc-500">
              ou
              <button type="button" onClick={() => setPicker({ itemId: item.id, originId: item.id })} className="inline-flex min-h-11 items-center gap-1.5 rounded font-semibold text-orange-700 hover:underline dark:text-orange-300">
                <SlicedIcon size={16} stroke={2} />
                Escolher dos fatiados recentes
              </button>
            </div>
          )}
          {parseWarnings.length > 0 && (
            <ul className="mb-4 list-none space-y-1 p-0 text-sm text-amber-700 dark:text-amber-300">
              {parseWarnings.map((w) => <li key={w}>{PARSE_WARNING_LABELS[w] ?? w}</li>)}
            </ul>
          )}


          <section aria-labelledby="quote-part">
            <h2 id="quote-part" className={H2_CLS}>{multi ? 'Itens' : 'A peça'}</h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
              <ClientNameField label="Cliente" value={form.customer} onChange={(customer) => update({ customer })} />
              <div ref={descRef}>
                <TextInput label="Descrição" value={form.description} onChange={(description) => update({ description })} />
              </div>
              {!multi && (
                <ItemEditor
                  item={item}
                  index={0}
                  ctx={ctx}
                  single
                  frozen={frozen}
                  breakdown={itemBreakdowns[0]}
                  missing={missing[item.id] ?? []}
                  onChange={(patch) => updateItem(item.id, patch)}
                  onRemove={null}
                  slice={sliceFor(item)}
                  table={tableFor(item)}
                />
              )}
              <div className="max-md:col-span-2">
                <Field label="Canal">
                  <select className={inputCls} value={form.channelId} onChange={(e) => update({ channelId: e.target.value })}>
                    {!ctx.channels.some((c) => c.id === form.channelId) && <option value={form.channelId} disabled>Canal removido: escolha outro</option>}
                    {ctx.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
              </div>
            </div>
          </section>

          {multi ? (
            <div ref={listRef} className="mt-5 grid grid-cols-1 gap-4">
              {form.items.map((it, i) => (
                <ItemEditor
                  key={it.id}
                  item={it}
                  index={i}
                  ctx={ctx}
                  single={false}
                  frozen={frozen}
                  breakdown={itemBreakdowns[i]}
                  missing={missing[it.id] ?? []}
                  onChange={(patch) => updateItem(it.id, patch)}
                  onRemove={() => removeItem(it.id)}
                  onFiles={(picked) => void handleFiles(picked, picked.length === 1 ? it.id : null, it.id)}
                  onPickRecent={hasAgent ? () => setPicker({ itemId: it.id, originId: it.id }) : undefined}
                  shownImage={shownImages[i]}
                  slice={sliceFor(it)}
                  table={tableFor(it)}
                />
              ))}
            </div>
          ) : (
            <section aria-labelledby="quote-filament" className="mt-7">
              <h2 id="quote-filament" className={H2_CLS}>Filamento</h2>
              <MaterialsEditor
                materials={item.materials}
                filaments={ctx.filaments}
                highlight={(missing[item.id] ?? []).includes('materials')}
                quantity={item.quantity}
                onChange={(materials) => updateItem(item.id, { materials })}
              />
              <div className="mt-4">
                <ItemImageField
                  image={shownImages[0]}
                  itemName={item.name}
                  colorHex={itemColorHex(item, ctx)}
                  disabled={frozen}
                  onChange={(image) => updateItem(item.id, { image })}
                />
              </div>
            </section>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <button type="button" className={secondaryButtonCls} onClick={addItem}>
              <PlusIcon size={16} stroke={2} />
              Adicionar item
            </button>
            {multi && (
              <label className={`${secondaryButtonCls} cursor-pointer has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40`}>
                <UploadIcon size={16} stroke={2} />
                Importar arquivos
                <input type="file" multiple aria-label="Importar arquivos" accept={IMPORT_ACCEPT} className="sr-only" disabled={frozen}
                  onChange={(e) => { const picked = Array.from(e.target.files ?? []); e.target.value = ''; void handleFiles(picked, null) }} />
              </label>
            )}
            {multi && hasAgent && (
              <button type="button" className={secondaryButtonCls} onClick={() => setPicker({ itemId: null, originId: null })}>
                <SlicedIcon size={16} stroke={2} />
                Escolher dos recentes
              </button>
            )}
          </div>
        </fieldset>

        {error && <p role="alert" className="mt-5 text-danger">{error}</p>}
        {warnings.length > 0 && (
          <ul aria-label="Avisos" className="mt-5 grid list-none gap-1.5 p-0">
            {warnings.map((w, i) => (
              <li key={i} className="flex items-center gap-2 text-sm text-danger">
                <AlertIcon size={16} stroke={2} />
                {w}
              </li>
            ))}
          </ul>
        )}

        {input && breakdown && !frozen && !empty && ctx.channels.length > 1 && (
          <ChannelCompare
            input={input}
            channels={ctx.channels}
            currentId={form.channelId}
            units={multi ? null : item.quantity}
            onPick={(channelId) => update({ channelId })}
          />
        )}

        {breakdown && (
          <details className="group mt-7 border-t border-zinc-300 pt-3.5 dark:border-zinc-700">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
              <span className="inline-flex transition-transform duration-200 ease-[cubic-bezier(.16,1,.3,1)] group-open:rotate-90">
                <ChevronRightIcon size={14} stroke={2.2} />
              </span>
              Ajustes deste orçamento
            </summary>
            <fieldset disabled={frozen} className="m-0 mt-3.5 grid min-w-0 grid-cols-2 gap-x-4 gap-y-3.5 border-0 p-0">
              <NumberInput
                label="Taxa de falha (%)"
                min={0}
                max={100}
                value={form.overrides.failureRatePct ?? ctx.settings.failureRatePct}
                onChange={(failureRatePct) => update({ overrides: { ...form.overrides, failureRatePct } })}
                help={FAILURE_HELP}
              />
              <NumberInput
                label="Margem (%)"
                min={0}
                value={form.overrides.marginPct ?? ctx.settings.marginPct}
                onChange={(marginPct) => update({ overrides: { ...form.overrides, marginPct } })}
                help={MARGIN_HELP}
              />
              <MoneyInput label="Embalagem" min={0} cents={form.packagingCents} onChange={(packagingCents) => update({ packagingCents })} />
              <MoneyInput label="Frete" min={0} cents={form.shippingCents} onChange={(shippingCents) => update({ shippingCents })} help={SHIPPING_HELP} />
              <div className="col-span-2 md:col-span-1">
                <DiscountField value={form.discount ?? null} onChange={(discount) => update({ discount })} />
              </div>
              {anyImage && (
                <label className="col-span-2 flex cursor-pointer items-center gap-2.5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                  <input
                    type="checkbox"
                    className="size-4 accent-orange-600"
                    checked={form.showImages ?? true}
                    onChange={(e) => update({ showImages: e.target.checked })}
                  />
                  <span>Mostrar imagens no PDF</span>
                </label>
              )}
              <div className="max-md:col-span-2">
                <Field label="Estilo do PDF">
                  <select
                    className={inputCls}
                    value={form.pdfStyle ?? ''}
                    onChange={(e) => update({ pdfStyle: (e.target.value || null) as PdfStyle | null })}
                  >
                    <option value="">Padrão ({PDF_STYLES.find((s) => s.value === (ctx.settings.pdfStyle ?? 'placa'))?.label})</option>
                    {PDF_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </Field>
              </div>
              {!anyImage && <p className="col-span-2 m-0 text-[13px] text-zinc-500">Sem imagens, o PDF sai no estilo Placa.</p>}
            </fieldset>
          </details>
        )}
      </div>

      {breakdown && (
        <div className="min-w-0 min-[1100px]:col-start-2 min-[1100px]:row-span-2 min-[1100px]:row-start-1">
          <PricePlate
            breakdown={breakdown}
            frozen={frozen}
            overridden={!multi && item.unitPriceCents !== null}
            quantity={frozen && !('items' in breakdown) ? item.quantity : 1}
            items={plateItems}
            extrasCents={form.packagingCents + form.shippingCents}
            filamentColor={filamentColor}
            // O preço final digitado já é com desconto: o item guarda o preço de antes dele.
            onFinalPrice={multi ? noop : (cents) => updateItem(item.id, { unitPriceCents: listFromFinal(cents, form.discount) / Math.max(1, item.quantity) })}
            onResetFinal={multi ? noop : () => updateItem(item.id, { unitPriceCents: null })}
            actions={actions?.(state)}
            pending={empty}
            onAddLabor={noLabor ? focusLabor : undefined}
            onRound={frozen ? undefined : roundPrices}
            totalGrams={totalGrams}
          />
        </div>
      )}

      {picker && (
        <SlicedPickerDialog
          onClose={() => setPicker(null)}
          onFiles={(files) => {
            const target = picker
            setPicker(null)
            void handleFiles(files, files.length === 1 ? target.itemId : null, target.originId)
          }}
        />
      )}

      {importing && (
        <ImportFilesDialog
          files={importing.files}
          printer={importPrinter}
          ctx={ctx}
          defaultName={form.description}
          resolveRow={(row) => {
            const st = slices.states[row.id]
            return st?.status === 'done' ? rowFromParsed(row, st.parsed, ctx) : row
          }}
          sliceBlocker={importPrinter && hasAgent ? slices.blocker(importPrinter) : null}
          sliceBlockerLink={importPrinter && hasAgent ? slices.blockerLink(importPrinter) : null}
          rowAction={!hasAgent ? undefined : (row, canSlice, blockerId) => {
            if (row.kind !== 'model' || !canSlice) return null
            const printer = importPrinter
            if (!printer) return null
            return <SliceControl state={slices.states[row.id]} blocker={slices.blocker(printer)} describedById={blockerId} onStart={() => void slices.start(row.id, row.file, printer)} onCancel={() => slices.cancel(row.id)} />
          }}
          onRowRemoved={(id) => slices.discard(id)}
          onCancel={() => {
            discardPending()
            setImporting(null)
          }}
          onAdd={onImportAdd}
        />
      )}

      {footerNode && <div className="min-w-0 min-[1100px]:col-start-1 min-[1100px]:row-start-2">{footerNode}</div>}
    </div>
  )
}
