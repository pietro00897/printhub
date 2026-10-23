import { useMemo, useState, type ReactNode } from 'react'
import { CalcError } from '../calc/calculateQuote'
import { calculateQuoteItems } from '../calc/calculateQuoteItems'
import { WARNING_LABELS, findWarnings } from '../calc/warnings'
import { STATUS_LABELS, type CalcBreakdown, type Quote, type QuoteItemsBreakdown } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS } from '../parser/types'
import { ConnectedSlicePanel } from '../slice/SlicePanel'
import { DurationInput } from '../ui/DurationInput'
import { Field, MoneyInput, NumberInput, TextInput, inputCls } from '../ui/fields'
import { AlertIcon, ChevronRightIcon, UploadIcon } from '../ui/icons'
import { applyParsedSlice, buildItemsCalcInput, emptyForm, formFromQuote, type ItemForm, type MissingField, type QuoteContext, type QuoteForm } from './form'
import { itemDisplayName } from './items'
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
  const [missing, setMissing] = useState<MissingField[]>([])
  const [parseWarnings, setParseWarnings] = useState<string[]>([])
  const [sliceFile, setSliceFile] = useState<File | null>(null)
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
  const warnings = input && breakdown && !frozen ? findWarnings({ materials: input.items[0].machine.materials, printHours: input.items[0].machine.printHours }, breakdown) : []

  const item = form.items[0]
  const update = (patch: Partial<Omit<QuoteForm, 'items'>>) => setForm((f) => ({ ...f, ...patch }))
  // Nesta etapa a tela edita só o primeiro item.
  const updateItem = (patch: Partial<ItemForm>) => {
    setForm((f) => ({ ...f, items: f.items.map((it, i) => (i === 0 ? { ...it, ...patch } : it)) }))
    setMissing((m) => m.filter((field) => !(field in patch)))
  }

  function applyParsed(parsed: ParsedSlice) {
    // `missing` depends only on the parsed file and ctx, not on the form, so it is safe to compute outside the updater.
    setForm((prev) => applyParsedSlice(prev, prev.items[0].id, parsed, ctx).form)
    const blank = emptyForm(ctx)
    setMissing(applyParsedSlice(blank, blank.items[0].id, parsed, ctx).missing)
    setParseWarnings(parsed.warnings)
  }

  async function onFile(file: File) {
    setSliceFile(null)
    // STL e 3MF sem fatiamento seguem para o agente em vez de preencher o formulário.
    if (file.name.toLowerCase().endsWith('.stl')) {
      setSliceFile(file)
      setParseWarnings([])
      return
    }
    const parsed = await parseSlicedFile(file)
    if (parsed.warnings.includes('not-sliced')) {
      setSliceFile(file)
      setParseWarnings([])
      return
    }
    applyParsed(parsed)
  }

  const slicePrinter = ctx.printers.find((p) => p.id === item.printerId) ?? ctx.printers[0]
  const state: EditorState = { form, breakdown, calc, frozen }
  const footerNode = footer?.(state)
  const filamentColor = ctx.filaments.find((f) => f.id === item.materials[0]?.filamentId)?.colorHex

  const plateItems = form.items.map((it, i) => ({
    name: itemDisplayName(it, i, form.description),
    quantity: it.quantity,
    subtotalCents: initial?.snapshot?.items?.[i]?.subtotalCents ?? (breakdown && 'items' in breakdown ? breakdown.items[i]?.subtotalCents : 0) ?? 0,
  }))

  const title = initial ? initial.description.trim() || 'Orçamento sem descrição' : 'Novo orçamento'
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
                if (file) void onFile(file)
              }}
            />
          </label>
          {parseWarnings.length > 0 && (
            <ul className="mb-4 list-none space-y-1 p-0 text-sm text-amber-700 dark:text-amber-300">
              {parseWarnings.map((w) => <li key={w}>{PARSE_WARNING_LABELS[w] ?? w}</li>)}
            </ul>
          )}

          {sliceFile && slicePrinter && (
            <div className="mb-6">
              <ConnectedSlicePanel key={`${sliceFile.name}-${sliceFile.size}`} file={sliceFile} printer={slicePrinter} onResult={(r) => applyParsed(r.parsed)} />
            </div>
          )}

          <section aria-labelledby="quote-part">
            <h2 id="quote-part" className={H2_CLS}>A peça</h2>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
              <TextInput label="Cliente" value={form.customer} onChange={(customer) => update({ customer })} />
              <TextInput label="Descrição" value={form.description} onChange={(description) => update({ description })} />
              <div className="max-md:col-span-2">
                <Field label="Impressora" highlight={missing.includes('printerId')}>
                  <select className={inputCls} value={item.printerId} onChange={(e) => updateItem({ printerId: e.target.value })}>
                    {ctx.printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </Field>
              </div>
              <div className="max-md:col-span-2">
                <DurationInput value={item.hoursText} highlight={missing.includes('hoursText')} onChange={(hoursText) => updateItem({ hoursText })} />
              </div>
              <NumberInput label="Quantidade" value={item.quantity} onChange={(n) => updateItem({ quantity: Math.max(1, Math.round(n)) })} />
              <div className="max-md:col-span-2">
                <Field label="Canal">
                  <select className={inputCls} value={form.channelId} onChange={(e) => update({ channelId: e.target.value })}>
                    {ctx.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
              </div>
            </div>
          </section>

          <section aria-labelledby="quote-filament" className="mt-7">
            <h2 id="quote-filament" className={H2_CLS}>Filamento</h2>
            <MaterialsEditor
              materials={item.materials}
              filaments={ctx.filaments}
              highlight={missing.includes('materials')}
              quantity={item.quantity}
              onChange={(materials) => updateItem({ materials })}
            />
          </section>
        </fieldset>

        {error && <p role="alert" className="mt-5 text-[#b42318] dark:text-[#f2867b]">{error}</p>}
        {warnings.length > 0 && (
          <ul aria-label="Avisos" className="mt-5 grid list-none gap-1.5 p-0">
            {warnings.map((w) => (
              <li key={w} className="flex items-center gap-2 text-sm text-[#b42318] dark:text-[#f2867b]">
                <AlertIcon size={16} stroke={2} />
                {WARNING_LABELS[w]}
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
              <NumberInput label="Horas de mão de obra" value={item.laborHours} onChange={(laborHours) => updateItem({ laborHours })} />
              <MoneyInput label="Embalagem" cents={form.packagingCents} onChange={(packagingCents) => update({ packagingCents })} />
              <MoneyInput label="Frete" cents={form.shippingCents} onChange={(shippingCents) => update({ shippingCents })} />
            </fieldset>
          </details>
        )}
      </div>

      {breakdown && (
        <div className="min-w-0 min-[1100px]:col-start-2 min-[1100px]:row-span-2 min-[1100px]:row-start-1">
          <PricePlate
            breakdown={breakdown}
            frozen={frozen}
            overridden={item.unitPriceCents !== null}
            quantity={frozen && !('items' in breakdown) ? item.quantity : 1}
            items={plateItems}
            extrasCents={form.packagingCents + form.shippingCents}
            filamentColor={filamentColor}
            onFinalPrice={(cents) => updateItem({ unitPriceCents: Math.round(cents / item.quantity) })}
            onResetFinal={() => updateItem({ unitPriceCents: null })}
            actions={actions?.(state)}
          />
        </div>
      )}

      {footerNode && <div className="min-w-0 min-[1100px]:col-start-1 min-[1100px]:row-start-2">{footerNode}</div>}
    </div>
  )
}
