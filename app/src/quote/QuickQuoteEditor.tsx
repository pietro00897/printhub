import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CalcError } from '../calc/calculateQuote'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { WARNING_LABELS, findWarnings } from '../calc/warnings'
import { STATUS_LABELS, type CalcBreakdown, type ItemBreakdown, type ItemImage, type PdfStyle, type Quote, type QuoteItemsBreakdown } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS } from '../parser/types'
import { ConnectedSlicePanel } from '../slice/SlicePanel'
import { Field, MoneyInput, NumberInput, TextInput, inputCls, secondaryButtonCls } from '../ui/fields'
import { AlertIcon, ChevronRightIcon, PlusIcon, UploadIcon } from '../ui/icons'
import { applyParsedSlice, buildItemsCalcInput, emptyForm, emptyItem, formFromQuote, type ItemForm, type MissingField, type QuoteContext, type QuoteForm } from './form'
import { ItemEditor } from './ItemEditor'
import { ItemImageField } from './ItemImageField'
import { itemColorHex, itemDisplayName, normalizeQuote, quoteTitle } from './items'
import { MaterialsEditor } from './MaterialsEditor'
import { PricePlate } from './PricePlate'

export interface EditorState {
  form: QuoteForm
  /** O que a placa mostra: o cálculo atual, ou o snapshot congelado. */
  breakdown: CalcBreakdown | null
  /** Cálculo por item; nulo em orçamento congelado (o snapshot manda). */
  calc: QuoteItemsBreakdown | null
  frozen: boolean
}

const noop = () => {}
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
  footer,
  actions,
  onDuplicate,
}: {
  ctx: QuoteContext
  initial?: Quote
  /** Abaixo do formulário (e da placa, em telas estreitas): comparação de mercado. */
  footer?: (s: EditorState) => ReactNode
  /** Dentro da placa de preço: WhatsApp, PDF, Salvar. */
  actions?: (s: EditorState) => ReactNode
  /** Orçamento congelado: "Duplicar para editar" no aviso. */
  onDuplicate?: () => Promise<void>
}) {
  const frozen = !!initial && initial.status !== 'draft'
  const [form, setForm] = useState<QuoteForm>(() => (initial ? formFromQuote(initial) : emptyForm(ctx)))
  const [missing, setMissing] = useState<Record<string, MissingField[]>>({})
  const [parseWarnings, setParseWarnings] = useState<string[]>([])
  const [sliceFile, setSliceFile] = useState<{ file: File; itemId: string } | null>(null)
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

  // Avisos por item; com 2 ou mais itens, cada aviso diz de qual item é. O prejuízo é do pedido todo.
  const warnings: string[] = []
  if (input && breakdown && !frozen) {
    input.items.forEach((it, i) => {
      const prefix = multi ? `${itemDisplayName(form.items[i], i)}: ` : ''
      for (const w of findWarnings({ materials: it.machine.materials, printHours: it.machine.printHours }, { ...breakdown, profitCents: 0 })) {
        warnings.push(`${prefix}${WARNING_LABELS[w]}`)
      }
    })
    if (breakdown.profitCents < 0) warnings.push(WARNING_LABELS['negative-margin'])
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

  const item = form.items[0]
  const update = (patch: Partial<Omit<QuoteForm, 'items'>>) => setForm((f) => ({ ...f, ...patch }))
  const updateItem = (id: string, patch: Partial<ItemForm>) => {
    setForm((f) => {
      // O primeiro item a ganhar imagem religa "Mostrar imagens no PDF" (volta ao automático).
      const firstImage = !!patch.image && !f.items.some((it) => it.image)
      return { ...f, ...(firstImage && { showImages: null }), items: f.items.map((it) => (it.id === id ? { ...it, ...patch } : it)) }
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
    setSliceFile((s) => (s?.itemId === id ? null : s))
  }

  // O item novo recebe o foco no campo de nome.
  useEffect(() => {
    const id = focusItemId.current
    if (!id) return
    focusItemId.current = null
    listRef.current?.querySelector<HTMLInputElement>(`[data-item-id="${id}"] input:not([type="file"])`)?.focus()
  }, [form.items.length])

  function applyParsed(parsed: ParsedSlice, itemId: string) {
    // `missing` depends only on the parsed file and ctx, not on the form, so it is safe to compute outside the updater.
    setForm((prev) => applyParsedSlice(prev, itemId, parsed, ctx).form)
    const blank = emptyForm(ctx)
    const found = applyParsedSlice(blank, blank.items[0].id, parsed, ctx).missing
    setMissing((m) => ({ ...m, [itemId]: found }))
    setParseWarnings(parsed.warnings)
  }

  async function onFile(file: File, itemId: string) {
    setSliceFile(null)
    // STL e 3MF sem fatiamento seguem para o agente em vez de preencher o formulário.
    if (file.name.toLowerCase().endsWith('.stl')) {
      setSliceFile({ file, itemId })
      setParseWarnings([])
      return
    }
    const parsed = await parseSlicedFile(file)
    if (parsed.warnings.includes('not-sliced')) {
      setSliceFile({ file, itemId })
      setParseWarnings([])
      return
    }
    applyParsed(parsed, itemId)
  }

  const sliceItem = sliceFile ? form.items.find((it) => it.id === sliceFile.itemId) : undefined
  const slicePrinter = ctx.printers.find((p) => p.id === (sliceItem ?? item).printerId) ?? ctx.printers[0]
  const state: EditorState = { form, breakdown, calc, frozen }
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
      <div className="min-w-0 min-[1100px]:col-start-1 min-[1100px]:row-start-1">
        <header className="mb-5 flex flex-col gap-1 md:flex-row md:items-baseline md:justify-between md:gap-4">
          <h1 className="text-[26px] leading-[1.1] tracking-[-0.02em] text-balance [font-stretch:112%] [font-weight:680] md:text-[30px]">{title}</h1>
          <p className="shrink-0 text-[13px] text-zinc-500">{statusLine}</p>
        </header>

        {frozen && initial && (
          <div
            role="status"
            className="mb-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-[#FBF1D9] px-3 py-2.5 text-sm text-[#6B4E0E] dark:bg-[#3A3220] dark:text-[#EBCB80]"
          >
            <span>Orçamento {STATUS_LABELS[initial.status].toLowerCase()}: valores congelados. Duplique para editar.</span>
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
            <label className="mb-6 flex cursor-pointer items-center gap-3.5 rounded-xl border-[1.5px] border-dashed border-zinc-400 px-4 py-3.5 text-zinc-500 transition-[border-color,background-color] duration-150 focus-within:border-orange-600 hover:border-orange-600 hover:bg-orange-600/5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:disabled]:hover:border-zinc-400 has-[:disabled]:hover:bg-transparent">
              <UploadIcon size={28} stroke={1.6} />
              <span>
                <strong className="block font-semibold text-zinc-900 dark:text-zinc-100">Preencher com o arquivo fatiado</strong>
                <small className="text-[13px]">.gcode, .3mf ou .gx traz tempo e gramas. Um .stl é fatiado pelo agente.</small>
              </span>
              <input
                type="file"
                aria-label="Arquivo fatiado"
                accept=".gcode,.gco,.3mf,.gx,.stl"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void onFile(file, item.id)
                }}
              />
            </label>
          )}
          {parseWarnings.length > 0 && (
            <ul className="mb-4 list-none space-y-1 p-0 text-sm text-amber-700 dark:text-amber-300">
              {parseWarnings.map((w) => <li key={w}>{PARSE_WARNING_LABELS[w] ?? w}</li>)}
            </ul>
          )}

          {sliceFile && slicePrinter && (
            <div className="mb-6">
              <ConnectedSlicePanel
                key={`${sliceFile.file.name}-${sliceFile.file.size}`}
                file={sliceFile.file}
                printer={slicePrinter}
                onResult={(r) => applyParsed(r.parsed, sliceFile.itemId)}
              />
            </div>
          )}

          <section aria-labelledby="quote-part">
            <h2 id="quote-part" className={H2_CLS}>{multi ? 'Itens' : 'A peça'}</h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
              <TextInput label="Cliente" value={form.customer} onChange={(customer) => update({ customer })} />
              <TextInput label="Descrição" value={form.description} onChange={(description) => update({ description })} />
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
                />
              )}
              <div className="max-md:col-span-2">
                <Field label="Canal">
                  <select className={inputCls} value={form.channelId} onChange={(e) => update({ channelId: e.target.value })}>
                    {ctx.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
              </div>
            </div>
          </section>

          {multi ? (
            <div ref={listRef} className="mt-5 grid gap-4">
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
                  onFile={(file) => void onFile(file, it.id)}
                  shownImage={shownImages[i]}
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
                  colorHex={itemColorHex(item, ctx)}
                  disabled={frozen}
                  onChange={(image) => updateItem(item.id, { image })}
                />
              </div>
            </section>
          )}

          <button type="button" className={`${secondaryButtonCls} mt-5`} onClick={addItem}>
            <PlusIcon size={16} stroke={2} />
            Adicionar item
          </button>
        </fieldset>

        {error && <p role="alert" className="mt-5 text-[#b42318] dark:text-[#f2867b]">{error}</p>}
        {warnings.length > 0 && (
          <ul aria-label="Avisos" className="mt-5 grid list-none gap-1.5 p-0">
            {warnings.map((w, i) => (
              <li key={i} className="flex items-center gap-2 text-sm text-[#b42318] dark:text-[#f2867b]">
                <AlertIcon size={16} stroke={2} />
                {w}
              </li>
            ))}
          </ul>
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
                value={form.overrides.failureRatePct ?? ctx.settings.failureRatePct}
                onChange={(failureRatePct) => update({ overrides: { ...form.overrides, failureRatePct } })}
              />
              <NumberInput
                label="Margem (%)"
                value={form.overrides.marginPct ?? ctx.settings.marginPct}
                onChange={(marginPct) => update({ overrides: { ...form.overrides, marginPct } })}
              />
              {!multi && <NumberInput label="Horas de mão de obra" value={item.laborHours} onChange={(laborHours) => updateItem(item.id, { laborHours })} />}
              <MoneyInput label="Embalagem" cents={form.packagingCents} onChange={(packagingCents) => update({ packagingCents })} />
              <MoneyInput label="Frete" cents={form.shippingCents} onChange={(shippingCents) => update({ shippingCents })} />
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
            onFinalPrice={multi ? noop : (cents) => updateItem(item.id, { unitPriceCents: Math.round(cents / item.quantity) })}
            onResetFinal={multi ? noop : () => updateItem(item.id, { unitPriceCents: null })}
            actions={actions?.(state)}
          />
        </div>
      )}

      {footerNode && <div className="min-w-0 min-[1100px]:col-start-1 min-[1100px]:row-start-2">{footerNode}</div>}
    </div>
  )
}
