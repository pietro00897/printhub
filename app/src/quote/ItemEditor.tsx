import { DurationInput } from '../ui/DurationInput'
import { Field, MoneyInput, NumberInput, TextInput, inputCls } from '../ui/fields'
import { CloseIcon, SlicedIcon, UploadIcon } from '../ui/icons'
import { Chip } from '../ui/layout'
import { formatBRL } from '../domain/money'
import type { ItemBreakdown, ItemImage } from '../domain/types'
import { itemColorHex, itemDisplayName } from './items'
import type { ItemForm, MissingField, QuoteContext } from './form'
import { IMPORT_ACCEPT } from './importFiles'
import { ItemImageField } from './ItemImageField'
import { LABOR_MINUTES_LABEL, hoursToMinutes, minutesToHours } from './helpTexts'
import { MaterialsEditor } from './MaterialsEditor'
import { SliceControl, type SliceMulti } from './SliceControl'
import type { BlockerLink, SliceState } from './useSliceJobs'

/**
 * Um item do orçamento. Com `single`, devolve só as células de impressora, tempo, quantidade e acabamento
 * (a tela de 1 item continua como era); com vários itens, é um bloco completo.
 */
export function ItemEditor({
  item,
  index,
  ctx,
  single,
  frozen,
  breakdown,
  missing,
  onChange,
  onRemove,
  onFiles,
  onPickRecent,
  shownImage,
  slice,
  table,
}: {
  item: ItemForm
  index: number
  ctx: QuoteContext
  single: boolean
  frozen: boolean
  breakdown: ItemBreakdown | null
  missing: MissingField[]
  onChange: (patch: Partial<ItemForm>) => void
  onRemove: (() => void) | null
  /** Link "Preencher com arquivo fatiado" do bloco (só com vários itens); aceita vários arquivos. */
  onFiles?: (files: File[]) => void
  /** Link "Escolher dos recentes": abre o seletor de fatiados recentes para este item. */
  onPickRecent?: () => void
  /** Imagem mostrada no lugar da do item (orçamento congelado: vem do snapshot). */
  shownImage?: ItemImage | null
  /** Controle "Fatiar no agente" do item estimado; ausente quando não há arquivo na memória. */
  slice?: { state?: SliceState; blocker: string | null; blockerLink?: BlockerLink | null; onStart: () => void; onCancel: () => void; onSeparate?: () => void } | null
  /** Item criado de vários arquivos ("um item só") com modelos crus: o fatiamento é da mesa inteira. */
  table?: { files: number; parts: { name: string; copies: number }[]; printerName: string } | null
}) {
  const printer = (
    <div className="max-md:col-span-2">
      <Field label="Impressora" highlight={missing.includes('printerId')}>
        <select className={inputCls} value={item.printerId} onChange={(e) => onChange({ printerId: e.target.value })}>
          {/* impressora apagada: mostra o aviso em vez de fingir que a primeira está escolhida */}
          {!ctx.printers.some((p) => p.id === item.printerId) && <option value={item.printerId} disabled>Impressora removida: escolha outra</option>}
          {ctx.printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
    </div>
  )
  const time = (
    <div className="max-md:col-span-2">
      <DurationInput value={item.hoursText} estimated={item.estimated} highlight={missing.includes('hoursText')} onChange={(hoursText) => onChange({ hoursText })} />
    </div>
  )
  const quantity = <NumberInput label="Quantidade" min={1} value={item.quantity} onChange={(n) => onChange({ quantity: Math.max(1, Math.round(n)) })} />
  // Acabamento em minutos por unidade (tirar suporte, lixar, embalar): guarda nas horas de mão de obra de sempre.
  const finishing = (
    <NumberInput
      label="Acabamento (min)"
      ariaLabel={LABOR_MINUTES_LABEL}
      min={0}
      value={hoursToMinutes(item.laborHours)}
      onChange={(min) => onChange({ laborHours: minutesToHours(min) })}
    />
  )
  const parts = table ? table.parts.reduce((sum, p) => sum + p.copies, 0) : 0
  const multi: SliceMulti | undefined = table ? { parts, itemName: itemDisplayName(item, index), printerName: table.printerName } : undefined
  const showStrip = item.estimated || slice?.state?.status === 'done'
  const strip = showStrip ? (
    <div className="col-span-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-zinc-500">
        {item.estimated && <Chip tone="warn">estimado</Chip>}
        {item.estimated && <span>Peso e tempo calculados pelo volume da malha.</span>}
        {item.estimated && table && <span>{table.files} {table.files === 1 ? 'arquivo' : 'arquivos'}, {parts} {parts === 1 ? 'peça' : 'peças'} numa mesa</span>}
        {slice && (
          <span className="md:ml-auto">
            <SliceControl state={slice.state} blocker={slice.blocker} blockerLink={slice.blockerLink} multi={multi} onStart={slice.onStart} onCancel={slice.onCancel} onSeparate={slice.onSeparate} />
          </span>
        )}
      </div>
      {item.estimated && table && (
        <details className="mt-1 text-[13px] text-zinc-500">
          <summary className="min-h-11 cursor-pointer py-2.5">Ver peças ({parts})</summary>
          <ul className="m-0 list-none space-y-0.5 p-0 pb-2 pl-4">
            {table.parts.map((p, n) => <li key={n} className="break-words">{p.name} ×{p.copies}</li>)}
          </ul>
        </details>
      )}
    </div>
  ) : null

  if (single) {
    return (
      <>
        {strip}
        {printer}
        {time}
        {quantity}
        {finishing}
      </>
    )
  }

  const name = itemDisplayName(item, index)
  const titleId = `item-${item.id}-title`
  // O unitário pode ter fração de centavo (total digitado ÷ quantidade): o campo mostra arredondado.
  // Com desconto, o campo é o unitário antes dele (o desconto vale para o pedido todo).
  const unitCents = Math.round(breakdown?.listUnitPriceCents ?? breakdown?.unitPriceCents ?? item.unitPriceCents ?? 0)
  const subtotalCents = breakdown?.listSubtotalCents ?? breakdown?.subtotalCents ?? unitCents * item.quantity

  return (
    <section aria-labelledby={titleId} data-item-id={item.id} className="min-w-0 rounded-xl border border-zinc-300 p-4 dark:border-zinc-700">
      <div className="mb-3.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
        <h3 id={titleId} className="min-w-0 truncate text-[15px] [font-stretch:106%] [font-weight:650]">{name}</h3>
        {onRemove && (
          <button
            type="button"
            aria-label={`Remover ${name}`}
            className="col-start-2 row-start-1 grid size-11 place-items-center rounded-lg border border-zinc-300 text-zinc-500 transition-colors hover:border-zinc-400 hover:text-zinc-900 disabled:opacity-40 md:size-9 dark:border-zinc-700 dark:hover:border-zinc-600 dark:hover:text-zinc-100"
            disabled={frozen}
            onClick={onRemove}
          >
            <CloseIcon size={16} stroke={2} />
          </button>
        )}
        {(onFiles || onPickRecent) && (
          <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-x-4">
            {onFiles && (
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded text-[13.5px] font-semibold text-orange-700 focus-within:outline-2 hover:underline has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 dark:text-orange-300">
                <UploadIcon size={16} stroke={2} />
                Preencher com arquivo fatiado
                <input
                  type="file"
                  multiple
                  aria-label={`Arquivos de ${name}`}
                  accept={IMPORT_ACCEPT}
                  className="sr-only"
                  disabled={frozen}
                  onChange={(e) => {
                    const picked = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    if (picked.length) onFiles(picked)
                  }}
                />
              </label>
            )}
            {onPickRecent && (
              <button
                type="button"
                aria-label={`Escolher dos fatiados recentes para ${name}`}
                disabled={frozen}
                onClick={onPickRecent}
                className="inline-flex min-h-11 items-center gap-1.5 rounded text-[13.5px] font-semibold text-orange-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50 dark:text-orange-300"
              >
                <SlicedIcon size={16} stroke={2} />
                Escolher dos recentes
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
        <div className="col-span-2">
          <TextInput label="Nome do item" value={item.name} onChange={(v) => onChange({ name: v })} />
        </div>
        {strip}
        {printer}
        {time}
        {quantity}
        {finishing}
      </div>

      <div className="mt-4">
        <MaterialsEditor
          materials={item.materials}
          filaments={ctx.filaments}
          highlight={missing.includes('materials')}
          quantity={item.quantity}
          onChange={(materials) => onChange({ materials })}
        />
      </div>

      <div className="mt-4">
        <ItemImageField
          image={shownImage !== undefined ? shownImage : item.image}
          itemName={name}
          colorHex={itemColorHex(item, ctx)}
          disabled={frozen}
          onChange={(image) => onChange({ image })}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-t border-zinc-300 pt-3.5 dark:border-zinc-700">
        <div className="w-40">
          <MoneyInput label="Unitário" min={0} cents={unitCents} onChange={(unitPriceCents) => onChange({ unitPriceCents })} />
        </div>
        <p className="m-0 flex items-baseline gap-2 text-sm">
          <span className="text-[13px] font-medium text-zinc-500">Subtotal</span>
          <b className="num text-base [font-weight:650]" data-testid={`subtotal-${item.id}`}>{formatBRL(subtotalCents)}</b>
        </p>
      </div>
      {item.unitPriceCents !== null && (
        <button
          type="button"
          disabled={frozen}
          className="mt-1.5 rounded py-0.5 text-[13.5px] font-semibold text-orange-700 hover:underline disabled:opacity-40 dark:text-orange-300"
          onClick={() => onChange({ unitPriceCents: null })}
        >
          Voltar ao preço sugerido
        </button>
      )}
    </section>
  )
}
