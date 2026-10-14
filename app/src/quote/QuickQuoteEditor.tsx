import { useMemo, useState, type ReactNode } from 'react'
import { CalcError, calculateQuote } from '../calc/calculateQuote'
import { WARNING_LABELS, findWarnings } from '../calc/warnings'
import { formatBRL } from '../domain/money'
import { STATUS_LABELS, type CalcBreakdown, type Quote } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS } from '../parser/types'
import { ConnectedSlicePanel } from '../slice/SlicePanel'
import { Field, MoneyInput, NumberInput, TextInput, inputCls } from '../ui/fields'
import { applyParsedSlice, buildCalcInput, emptyForm, formFromQuote, type MissingField, type QuoteContext, type QuoteForm } from './form'
import { MaterialsEditor } from './MaterialsEditor'
import { ResultPanel } from './ResultPanel'

export interface EditorState {
  form: QuoteForm
  breakdown: CalcBreakdown | null
  frozen: boolean
}

export function QuickQuoteEditor({ ctx, initial, footer }: { ctx: QuoteContext; initial?: Quote; footer?: (s: EditorState) => ReactNode }) {
  const frozen = !!initial && initial.status !== 'draft'
  const [form, setForm] = useState<QuoteForm>(() => (initial ? formFromQuote(initial) : emptyForm(ctx)))
  const [missing, setMissing] = useState<MissingField[]>([])
  const [parseWarnings, setParseWarnings] = useState<string[]>([])
  const [sliceFile, setSliceFile] = useState<File | null>(null)

  const input = useMemo(() => buildCalcInput(form, ctx), [form, ctx])
  const { breakdown, error } = useMemo(() => {
    if (frozen && initial?.snapshot) return { breakdown: initial.snapshot.breakdown, error: null }
    if (!input) return { breakdown: null, error: 'Cadastre uma impressora e um canal de venda em Config.' }
    try {
      return { breakdown: calculateQuote(input), error: null }
    } catch (e) {
      return { breakdown: null, error: e instanceof CalcError ? e.message : 'Erro no cálculo.' }
    }
  }, [input, frozen, initial])
  const warnings = input && breakdown && !frozen ? findWarnings(input, breakdown) : []

  const update = (patch: Partial<QuoteForm>) => {
    setForm((f) => ({ ...f, ...patch }))
    setMissing((m) => m.filter((field) => !(field in patch)))
  }

  function applyParsed(parsed: ParsedSlice) {
    // `missing` depends only on the parsed file and ctx, not on the form, so it is safe to compute outside the updater.
    setForm((prev) => applyParsedSlice(prev, parsed, ctx).form)
    setMissing(applyParsedSlice(emptyForm(ctx), parsed, ctx).missing)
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

  const slicePrinter = ctx.printers.find((p) => p.id === form.printerId) ?? ctx.printers[0]

  return (
    <div className="space-y-4">
      {frozen && initial && (
        <div role="status" className="rounded-lg bg-amber-100 p-3 text-sm text-amber-900">
          Orçamento {STATUS_LABELS[initial.status].toLowerCase()}: valores congelados. Duplique para editar.
        </div>
      )}

      <fieldset disabled={frozen} className="space-y-4">
        <label className="block cursor-pointer rounded-xl border-2 border-dashed border-zinc-300 p-4 text-center text-sm dark:border-zinc-700">
          Escolher arquivo fatiado (.gcode, .3mf, .gx) ou .stl para fatiar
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
          <ul className="text-sm text-amber-700">
            {parseWarnings.map((w) => <li key={w}>{PARSE_WARNING_LABELS[w] ?? w}</li>)}
          </ul>
        )}

        {sliceFile && slicePrinter && (
          <ConnectedSlicePanel key={`${sliceFile.name}-${sliceFile.size}`} file={sliceFile} printer={slicePrinter} onResult={(r) => applyParsed(r.parsed)} />
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <TextInput label="Cliente" value={form.customer} onChange={(customer) => update({ customer })} />
          <TextInput label="Descrição" value={form.description} onChange={(description) => update({ description })} />
          <Field label="Impressora" highlight={missing.includes('printerId')}>
            <select className={inputCls} value={form.printerId} onChange={(e) => update({ printerId: e.target.value })}>
              {ctx.printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <TextInput
            label="Tempo de impressão"
            placeholder="4h20"
            value={form.hoursText}
            highlight={missing.includes('hoursText')}
            onChange={(hoursText) => update({ hoursText })}
          />
          <NumberInput label="Quantidade" value={form.quantity} onChange={(n) => update({ quantity: Math.max(1, Math.round(n)) })} />
          <Field label="Canal">
            <select className={inputCls} value={form.channelId} onChange={(e) => update({ channelId: e.target.value })}>
              {ctx.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        </div>

        <MaterialsEditor
          materials={form.materials}
          filaments={ctx.filaments}
          highlight={missing.includes('materials')}
          quantity={form.quantity}
          onChange={(materials) => update({ materials })}
        />
      </fieldset>

      {error && <p role="alert" className="text-red-600">{error}</p>}
      {warnings.length > 0 && (
        <ul aria-label="Avisos" className="text-sm text-amber-700">
          {warnings.map((w) => <li key={w}>{WARNING_LABELS[w]}</li>)}
        </ul>
      )}

      {breakdown && (
        <ResultPanel
          breakdown={breakdown}
          frozen={frozen}
          overridden={form.finalPriceCents !== null}
          onFinalPrice={(finalPriceCents) => update({ finalPriceCents })}
          onResetFinal={() => update({ finalPriceCents: null })}
        />
      )}

      {breakdown && (
        <details className="rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
          <summary className="cursor-pointer text-sm">Ver detalhamento e ajustes</summary>
          <dl className="mt-3 grid grid-cols-2 gap-1 text-sm">
            <dt>Filamento</dt><dd>{formatBRL(breakdown.filamentCents)}</dd>
            <dt>Energia</dt><dd>{formatBRL(breakdown.energyCents)}</dd>
            <dt>Desgaste</dt><dd>{formatBRL(breakdown.wearCents)}</dd>
            <dt>Mão de obra</dt><dd>{formatBRL(breakdown.laborCents)}</dd>
            <dt>Custo unitário (com falhas)</dt><dd>{formatBRL(breakdown.unitCostCents)}</dd>
            <dt>Taxas do canal</dt><dd>{formatBRL(breakdown.commissionCents)}</dd>
          </dl>
          <fieldset disabled={frozen} className="mt-3 grid gap-3 md:grid-cols-2">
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
            <NumberInput label="Horas de mão de obra" value={form.laborHours} onChange={(laborHours) => update({ laborHours })} />
            <MoneyInput label="Embalagem" cents={form.packagingCents} onChange={(packagingCents) => update({ packagingCents })} />
            <MoneyInput label="Frete" cents={form.shippingCents} onChange={(shippingCents) => update({ shippingCents })} />
          </fieldset>
        </details>
      )}

      {footer?.({ form, breakdown, frozen })}
    </div>
  )
}
