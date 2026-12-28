import { useEffect, useRef, useState } from 'react'
import { formatBRL, parseBRL } from '../domain/money'
import type { Filament, Location } from '../domain/types'
import { sortFilaments } from '../filaments/sort'
import { filamentLabel } from '../quote/form'
import { inputCls, secondaryButtonCls } from '../ui/fields'
import { AlertIcon, CloseIcon } from '../ui/icons'
import { Chip, Swatch } from '../ui/layout'
import { captionCls, DOUBT_FIELD_CLS, previewTableCols, QuantityInput, removeCls } from '../ui/rowParts'
import type { Tone } from '../ui/tones'
import { formatG } from './format'
import { firstFieldOf } from './rowFocus'
import { parseBrNumber } from './importList'
import type { UncertainField } from './importList'
import {
  clearDoubt, confirmDoubts, doubtNames, doubtNote, groupNote, hasOpenDoubt, isDoubtful, NEW_FILAMENT, pickFilament, priceChange, rowErrors, shortcutLabel,
  type PreviewRow, type PreviewStatus, type PriceGroup, type PriceIndex,
  MISSING_PREFIX,
} from './importPreview'

const STATUS_LABEL: Record<PreviewStatus, string> = { existe: 'existe', novo: 'novo', conferir: 'conferir', 'nao-entendi': 'não entendi' }
const STATUS_TONE: Record<PreviewStatus, Tone> = { existe: 'ok', novo: 'neutral', conferir: 'warn', 'nao-entendi': 'bad' }

const centsToText = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')
const smallCaption = 'mb-1 block text-[13px] text-zinc-500 @4xl:hidden'
const fieldCls = `${inputCls} aria-invalid:border-danger`
const doubtCaptionCls = 'mb-1 flex items-center gap-1 text-[13px] text-amber-900 dark:text-amber-200 @4xl:hidden'
const ids = (...xs: Array<string | undefined>) => xs.filter(Boolean).join(' ') || undefined
const MSG_PICK = 'Escolha o filamento.'
const MSG_QTY = 'Use de 1 a 50.'

/** Campo numérico em texto: deixa digitar "89," sem apagar e reescreve só quando o valor muda por fora. */
function DecimalField<T extends number | null>({ label, value, placeholder, invalid, uncertain, describedBy, parse, format, onChange }: {
  label: string
  value: T
  placeholder?: string
  invalid?: boolean
  uncertain?: boolean
  describedBy?: string
  parse: (text: string) => T
  format: (v: T) => string
  onChange: (v: T) => void
}) {
  const [text, setText] = useState(format(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (parse(text) !== value) setText(format(value))
  }
  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      data-uncertain={(uncertain && !invalid) || undefined}
      inputMode="decimal"
      className={`${fieldCls} num ${DOUBT_FIELD_CLS}`}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value)
        onChange(parse(e.target.value))
      }}
      onBlur={() => setText(format(value))}
    />
  )
}

function FilamentPicker({ row, filaments, onChange, describedBy, invalid }: { row: PreviewRow; filaments: Filament[]; onChange: (r: PreviewRow) => void; describedBy?: string; invalid: boolean }) {
  const ids = row.filamentId && !row.candidates.includes(row.filamentId) ? [row.filamentId, ...row.candidates] : row.candidates
  const options = ids.map((id) => filaments.find((f) => f.id === id)).filter((f): f is Filament => !!f)
  // os demais filamentos ativos, em ordem alfabética: a pessoa pode trocar por qualquer um, mesmo numa linha "existe"
  const others = sortFilaments(filaments.filter((f) => !f.archived && !f.deleted && !ids.includes(f.id)))
  const current = row.choice === 'new' ? NEW_FILAMENT : (row.filamentId ?? '')
  const swatch = filaments.find((f) => f.id === row.filamentId)?.colorHex ?? (row.choice === 'new' ? row.newFilament.colorHex : 'transparent')
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"><Swatch size={16} color={swatch} /></span>
      <select
        aria-label={`Filamento da linha ${row.lineNo}`}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={`${fieldCls} pl-[38px]`}
        value={current}
        onChange={(e) => onChange(pickFilament(row, e.target.value))}
      >
        <option value="">Escolha o filamento</option>
        {options.length > 0 && others.length > 0 ? (
          <optgroup label="Mais parecidos">{options.map((f) => <option key={f.id} value={f.id}>{filamentLabel(f)}</option>)}</optgroup>
        ) : (
          options.map((f) => <option key={f.id} value={f.id}>{filamentLabel(f)}</option>)
        )}
        {others.length > 0 && (
          <optgroup label={options.length > 0 ? 'Outros filamentos' : 'Filamentos do catálogo'}>{others.map((f) => <option key={f.id} value={f.id}>{filamentLabel(f)}</option>)}</optgroup>
        )}
        <option value={NEW_FILAMENT}>Criar filamento novo</option>
      </select>
    </span>
  )
}

export interface PreviewRowProps {
  row: PreviewRow
  filaments: Filament[]
  places: Location[]
  /** Grupos de preço do lote (a mesma função que o serviço usa ao lançar). */
  index: PriceIndex
  /** Linha "existe" sem pendência no celular: resumo de uma linha com [Editar]. */
  compact: boolean
  onChange: (row: PreviewRow) => void
  onRemove: () => void
  onOpen: () => void
  /** A linha ficou sem dúvida aberta (editando o último campo ou em "Está certo"). */
  onDoubtsCleared?: (lineNo: number) => void
  /** "Ler de novo" de uma linha não entendida: a tela troca a linha pelas compras lidas. */
  onReparse: (row: PreviewRow) => void
  onApplyPrice: (group: PriceGroup, row: PreviewRow) => void
}

/** Uma linha da prévia. Uma só marcação para as três faixas (cartão, cartão em linha e tabela), pela largura do contêiner. */
export function ImportPreviewRow({ row, filaments, places, index, compact, onChange, onRemove, onOpen, onDoubtsCleared, onReparse, onApplyPrice }: PreviewRowProps) {
  const n = row.lineNo
  const liRef = useRef<HTMLLIElement>(null)
  const wantFocus = useRef(false)
  useEffect(() => {
    if (compact || !wantFocus.current) return
    wantFocus.current = false
    firstFieldOf(liRef.current)?.focus()
  }, [compact])
  const focusTitle = useRef(false)
  const titleId = `${row.key}-title`
  const errId = `${row.key}-err`
  const noteId = `${row.key}-note`
  const priceHelpId = `${row.key}-price`
  const groupId = `${row.key}-group`
  const filament = filaments.find((f) => f.id === row.filamentId)
  const errors = row.status === 'nao-entendi' ? [] : rowErrors(row)
  const change = priceChange(row, filaments, index)
  const group = index.byRow.get(row.key)
  const conflict = group?.conflict ? group : null
  const has = (msg: string) => errors.includes(msg)
  const missingNew = errors.some((e) => e.startsWith(MISSING_PREFIX))
  const doubtId = `${row.key}-doubt`
  const doubts = hasOpenDoubt(row)
  const doubt = (f: UncertainField) => isDoubtful(row, f)
  const set = (patch: Partial<PreviewRow>) => onChange({ ...row, ...patch })
  /** Editar um campo duvidoso tira só a dúvida dele; a linha continua aberta mesmo que fique sem dúvida. */
  const edit = (field: UncertainField, patch: Partial<PreviewRow>) => {
    const changed = (Object.keys(patch) as Array<keyof PreviewRow>).some((k) => patch[k] !== row[k])
    const next = changed ? clearDoubt({ ...row, ...patch }, field) : { ...row, ...patch }
    if (doubts && next.uncertain.length < row.uncertain.length) {
      onOpen()
      if (next.uncertain.length === 0) onDoubtsCleared?.(row.lineNo)
    }
    onChange(next)
  }
  const confirm = () => {
    onOpen()
    focusTitle.current = true
    onChange(confirmDoubts(row))
    onDoubtsCleared?.(row.lineNo)
  }
  useEffect(() => {
    if (!focusTitle.current || compact) return
    focusTitle.current = false
    document.getElementById(titleId)?.focus()
  })
  const setNew = (patch: Partial<PreviewRow['newFilament']>) => onChange({ ...row, newFilament: { ...row.newFilament, ...patch } })
  const label = row.choice === 'existing' && filament ? filamentLabel(filament) : row.choice === 'new' ? 'Filamento novo' : 'Sem filamento escolhido'

  const removeBtn = (cls: string) => (
    <button type="button" data-remove aria-label={`Remover linha ${n}`} className={`${removeCls} ${cls}`} onClick={onRemove}>
      <CloseIcon size={16} stroke={2} />
    </button>
  )

  if (row.status === 'nao-entendi') {
    return (
      <li data-row-key={row.key} aria-labelledby={titleId} className="px-4 py-3">
        <p id={titleId} className="m-0 mb-2 flex items-center gap-2">
          <span className="sr-only">Linha {n}, não entendi</span>
          <span aria-hidden className="contents"><Chip tone="bad">não entendi</Chip><span className="font-medium">Linha {n}</span></span>
        </p>
        <input aria-label={`Texto da linha ${n}`} aria-describedby={`${row.key}-help`} className={fieldCls} value={row.raw} onChange={(e) => set({ raw: e.target.value })} />
        <p id={`${row.key}-help`} className="m-0 mt-1 text-[12.5px] text-zinc-500">Corrija o texto e leia de novo, ou descarte.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={secondaryButtonCls} aria-label={`Ler de novo a linha ${n}`} onClick={() => onReparse(row)}>Ler de novo</button>
          <button type="button" data-remove className={secondaryButtonCls} aria-label={`Descartar a linha ${n}`} onClick={onRemove}>Descartar</button>
        </div>
      </li>
    )
  }

  if (compact) {
    const where = places.find((l) => l.id === row.locationId)?.name ?? 'Sem local'
    return (
      <li ref={liRef} data-row-key={row.key} aria-labelledby={titleId} className="flex items-center gap-1 py-1 pl-4 pr-2">
        <button
          type="button"
          aria-label={`Editar linha ${n}, ${label}`}
          className="block min-h-11 min-w-0 flex-1 cursor-pointer rounded-lg border-0 bg-transparent px-0 py-1.5 text-left"
          onClick={() => {
            wantFocus.current = true
            onOpen()
          }}
        >
          <span id={titleId} className="sr-only">Linha {n}, existe, {label}</span>
          <span aria-hidden className="flex min-w-0 items-center gap-2">
            <Swatch size={16} color={filament?.colorHex ?? 'transparent'} />
            <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{label}</span>
          </span>
          <span aria-hidden className="mt-1 flex min-w-0 items-start gap-2">
            <Chip tone="ok">existe</Chip>
            <span className="num min-w-0 text-[12.5px] text-zinc-500 [overflow-wrap:anywhere]">
              {row.quantity} × {formatG(row.netG)}{row.priceCents !== null ? ` · ${formatBRL(row.priceCents)}` : ''} · {where}
            </span>
          </span>
        </button>
        {removeBtn('shrink-0')}
      </li>
    )
  }

  const errIds = errors.length ? errId : undefined
  return (
    <li ref={liRef} data-row-key={row.key} aria-labelledby={titleId} className={`grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-4 py-3 @2xl:grid-cols-[4.5rem_6rem_7rem_minmax(0,1fr)_2.75rem] ${previewTableCols}`}>
      <p id={titleId} tabIndex={-1} className="col-span-2 row-start-1 m-0 flex min-w-0 items-center gap-2 outline-none @2xl:col-span-4 @4xl:col-span-1 @4xl:min-h-[42px]">
        <span className="sr-only">Linha {n}, {doubts ? `conferir ${doubtNames(row.uncertain)}` : STATUS_LABEL[row.status]}, {label}</span>
        <span aria-hidden className="contents">
          <Chip tone={doubts ? 'warn' : STATUS_TONE[row.status]}>{doubts ? 'conferir' : STATUS_LABEL[row.status]}</Chip>
          <span className="text-[13px] text-zinc-500 @4xl:hidden">Linha {n}</span>
        </span>
      </p>

      <div className="col-span-3 min-w-0 @2xl:col-span-5 @4xl:col-span-1 @4xl:col-start-2 @4xl:row-start-1">
        {/* O seletor aparece em toda linha lida, inclusive "existe": se o app escolheu errado, a pessoa troca aqui. */}
        <FilamentPicker row={row} filaments={filaments} onChange={onChange} describedBy={errIds} invalid={has(MSG_PICK)} />
        {row.status === 'novo' && row.choice === 'new' && row.candidates.length > 0 && (
          <p className="m-0 mt-1 text-[12.5px] text-zinc-500">Nenhum filamento do estoque tem a mesma marca e cor: vai criar um filamento novo. Se for o mesmo, escolha-o acima.</p>
        )}
        {row.choice === 'new' && (
          <div className="mt-2 grid grid-cols-2 gap-2 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_2.75rem]">
            <label className="block min-w-0">
              <span className={smallCaption}>Marca</span>
              <input aria-label={`Marca da linha ${n}`} aria-invalid={(missingNew && !row.newFilament.brand.trim()) || undefined} aria-describedby={errIds} className={fieldCls} value={row.newFilament.brand} onChange={(e) => setNew({ brand: e.target.value })} />
            </label>
            <label className="block min-w-0">
              <span className={smallCaption}>Tipo</span>
              <input aria-label={`Tipo da linha ${n}`} aria-invalid={(missingNew && !row.newFilament.type.trim()) || undefined} aria-describedby={errIds} className={fieldCls} value={row.newFilament.type} onChange={(e) => setNew({ type: e.target.value })} />
            </label>
            <label className="block min-w-0">
              <span className={smallCaption}>Cor</span>
              <input aria-label={`Cor da linha ${n}`} aria-invalid={(missingNew && !row.newFilament.colorName.trim()) || undefined} aria-describedby={errIds} className={fieldCls} value={row.newFilament.colorName} onChange={(e) => setNew({ colorName: e.target.value })} />
            </label>
            <label className="block min-w-0">
              <span className={smallCaption}>Amostra</span>
              <input type="color" aria-label={`Amostra da linha ${n}`} className="h-[42px] w-full cursor-pointer rounded-lg border border-zinc-300 bg-white p-1 dark:border-zinc-700 dark:bg-zinc-900" value={row.newFilament.colorHex} onChange={(e) => setNew({ colorHex: e.target.value, colorEstimated: false })} />
            </label>
            {row.newFilament.colorEstimated && (
              <p className="col-span-full m-0 flex flex-wrap items-center gap-2"><Chip tone="warn">estimada</Chip><span className="text-[12.5px] text-zinc-500">A cor veio do nome. Ajuste a amostra se precisar.</span></p>
            )}
          </div>
        )}
      </div>

      <div className="min-w-0 @2xl:col-start-1 @2xl:row-start-2 @4xl:col-start-3 @4xl:row-start-1">
        <span className={doubt('quantity') ? doubtCaptionCls : captionCls}>{doubt('quantity') && <AlertIcon size={14} stroke={2} />}Qtd.</span>
        <QuantityInput label={`Quantidade da linha ${n}`} value={row.quantity} disabled={false} invalid={has(MSG_QTY)} uncertain={doubt('quantity')} describedBy={ids(errIds, doubt('quantity') ? doubtId : undefined)} onChange={(q) => edit('quantity', { quantity: q })} />
      </div>
      <div className="min-w-0 @2xl:col-start-2 @2xl:row-start-2 @4xl:col-start-4 @4xl:row-start-1">
        <span className={doubt('netG') ? doubtCaptionCls : captionCls}>{doubt('netG') && <AlertIcon size={14} stroke={2} />}Peso (g)</span>
        <DecimalField
          label={`Peso líquido da linha ${n}`}
          value={row.netG}
          invalid={has('Informe o peso em gramas.')}
          uncertain={doubt('netG')}
          describedBy={ids(errIds, doubt('netG') ? doubtId : undefined)}
          parse={(t) => parseBrNumber(t) ?? 0}
          format={(v) => (v ? String(v).replace('.', ',') : '')}
          onChange={(v) => edit('netG', { netG: v })}
        />
      </div>
      <div className="min-w-0 @2xl:col-start-3 @2xl:row-start-2 @4xl:col-start-5 @4xl:row-start-1">
        <span className={doubt('priceCents') ? doubtCaptionCls : captionCls}>{doubt('priceCents') && <AlertIcon size={14} stroke={2} />}Preço (R$)</span>
        <DecimalField<number | null>
          label={`Preço pago da linha ${n}`}
          value={row.priceCents}
          invalid={has('Informe o preço.')}
          uncertain={doubt('priceCents')}
          describedBy={ids(errIds, doubt('priceCents') ? doubtId : undefined, conflict ? groupId : undefined, change ? noteId : undefined, filament && row.priceCents === null ? priceHelpId : undefined)}
          placeholder={filament ? centsToText(filament.pricePaidCents) : undefined}
          parse={parseBRL}
          format={(v) => (v === null ? '' : centsToText(v))}
          onChange={(v) => edit('priceCents', { priceCents: v })}
        />
      </div>
      <div className="col-span-3 min-w-0 @2xl:col-span-1 @2xl:col-start-4 @2xl:row-start-2 @4xl:col-start-6 @4xl:row-start-1">
        <span className={captionCls}>Local</span>
        <select aria-label={`Local da linha ${n}`} className={fieldCls} value={row.locationId} onChange={(e) => set({ locationId: e.target.value })}>
          {!places.some((l) => l.id === row.locationId) && <option value={row.locationId}>Sem local</option>}
          {places.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </div>
      {removeBtn('col-start-3 row-start-1 justify-self-end @2xl:col-start-5 @4xl:col-start-7')}

      <div className="col-span-3 min-w-0 space-y-1 @2xl:col-span-5 @4xl:col-start-2">
        {doubts && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p id={doubtId} className="m-0 flex min-w-0 flex-1 basis-48 items-start gap-1.5 text-[12.5px] text-amber-900 dark:text-amber-200">
              <AlertIcon size={16} stroke={2} />
              <span>{doubtNote(row.uncertain)}</span>
            </p>
            <button type="button" className={secondaryButtonCls} aria-label={`Está certo, linha ${n}`} aria-describedby={doubtId} onClick={confirm}>Está certo</button>
          </div>
        )}
        {filament && row.priceCents === null && <p id={priceHelpId} className="m-0 text-[12.5px] text-zinc-500">Mantém {formatBRL(filament.pricePaidCents)}.</p>}
        {conflict && (
          <>
            <p id={groupId} className="m-0 flex max-w-[75ch] items-start gap-1.5 text-[12.5px] text-amber-900 dark:text-amber-200">
              <AlertIcon size={16} stroke={2} />
              <span>{groupNote(conflict)}</span>
            </p>
            <button
              type="button"
              aria-describedby={groupId}
              className="ml-[22px] inline-flex min-h-11 items-center rounded text-[13.5px] font-semibold text-orange-700 hover:underline dark:text-orange-300"
              onClick={() => onApplyPrice(conflict, row)}
            >
              {shortcutLabel(conflict, row)}
            </button>
          </>
        )}
        {change && (
          <p id={noteId} className="m-0 flex items-start gap-1.5 text-[12.5px] text-amber-900 dark:text-amber-200">
            <AlertIcon size={16} stroke={2} />
            <span>Preço novo: {formatBRL(change.toCents)} (era {formatBRL(change.fromCents)}). Vale para orçamentos novos.</span>
          </p>
        )}
        {errors.length > 0 && <p id={errId} className="m-0 text-[12.5px] text-danger">{errors.join(' ')}</p>}
        {doubts ? (
          <p className="m-0 text-[12.5px] text-zinc-500 [overflow-wrap:anywhere]">Linha {n} · “{row.raw}”</p>
        ) : (
          <p className="m-0 truncate text-[12.5px] text-zinc-500" title={row.raw}>Linha {n} · {row.raw}</p>
        )}
      </div>
    </li>
  )
}
