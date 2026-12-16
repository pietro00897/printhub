import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { formatHours } from '../domain/duration'
import type { PrinterProfile } from '../domain/types'
import { newId } from '../domain/ids'
import { formatG } from '../stock/format'
import { Modal } from '../ui/Modal'
import { buttonCls, inputCls, secondaryButtonCls, TextInput } from '../ui/fields'
import { captionCls, QuantityInput, removeCls } from '../ui/rowParts'
import { AlertIcon, CloseIcon, SlicedIcon, UploadIcon } from '../ui/icons'
import { PICKER_SUBTITLE } from '../sliced/pickerText'
import { PURGE_INCLUDED_NOTE, toolChangesLabel } from '../parser/types'
import { SlicedPicker } from '../sliced/SlicedPicker'
import { Chip, EmptyState, errorCls, h2Cls, Swatch } from '../ui/layout'
import type { QuoteContext } from './form'
import { IMPORT_ACCEPT, importSummary, readImportFile, reestimateRow, type ImportRow } from './importFiles'
import type { ImportMode } from './mergeImport'
import { ConfigLink } from './SliceControl'
import type { BlockerLink } from './useSliceJobs'

interface Entry { id: string; file: File; row: ImportRow | null }

const noop = (r: ImportRow) => r

/** O motivo vira a frase única da janela: "Fatiar no agente indisponível: …." (sem ponto duplo). */
const blockerText = (reason: string) => {
  // Só a 1ª letra desce: os avisos de perfil começam por artigo ("A Ender 3…", "O perfil…").
  const r = reason.replace(/^Fatiar /, '').replace(/[.]$/, '')
  return `Fatiar no agente indisponível: ${r.charAt(0).toLowerCase()}${r.slice(1)}.`
}

const HINTS: Record<ImportMode, string> = {
  separate: 'Cada arquivo vira um item com preço próprio.',
  single: 'As peças viram um kit, com peso e tempo somados.',
}

/** Colunas da linha no PC; o cabeçalho usa a mesma grade. */
const DESKTOP_COLS = '@4xl:grid-cols-[minmax(0,1fr)_4.5rem_19rem_9.5rem_2.75rem]'
function FilamentSelect({ row, ctx, onChange, describedBy }: { row: ImportRow; ctx: QuoteContext; onChange: (filamentId: string) => void; describedBy?: string }) {
  if (row.materials.length > 1) {
    const names = row.materials.map((m) => ctx.filaments.find((f) => f.id === m.filamentId)).map((f) => (f ? `${f.type} ${f.colorName}` : 'Filamento removido'))
    const text = `${row.materials.length} cores: ${names.join(', ')}`
    return (
      <span className="flex min-h-[42px] min-w-0 items-center gap-1.5" title={text}>
        {row.materials.map((m, i) => (
          <Swatch key={i} size={16} color={ctx.filaments.find((f) => f.id === m.filamentId)?.colorHex ?? 'transparent'} />
        ))}
        <span className="truncate text-sm">{text}</span>
      </span>
    )
  }
  const current = row.materials[0]?.filamentId ?? ''
  const currentFilament = ctx.filaments.find((f) => f.id === current)
  return (
    <span className="relative block">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2">
        <Swatch size={16} color={ctx.filaments.find((f) => f.id === current)?.colorHex ?? 'transparent'} />
      </span>
      <select aria-label={`Filamento de ${row.file.name}`} aria-describedby={describedBy} title={currentFilament ? `${currentFilament.type} ${currentFilament.colorName} (${currentFilament.brand})` : undefined} className={`${inputCls} pl-[38px]`} value={current} onChange={(e) => onChange(e.target.value)}>
        {ctx.filaments.filter((f) => !f.archived || f.id === current).map((f) => (
          <option key={f.id} value={f.id}>{f.type} {f.colorName} ({f.brand})</option>
        ))}
      </select>
    </span>
  )
}

export function ImportFilesDialog({
  files,
  ctx,
  printer,
  defaultName,
  onCancel,
  onAdd,
  rowAction,
  sliceBlocker = null,
  sliceBlockerLink = null,
  resolveRow = noop,
  onRowRemoved,
}: {
  files: File[]
  ctx: QuoteContext
  /** Impressora da importação (a do item de origem): base da estimativa de tempo. Ausente, a 1ª. */
  printer?: PrinterProfile
  /** Descrição do orçamento: padrão do "Nome do item". */
  defaultName: string
  onCancel: () => void
  onAdd: (rows: ImportRow[], mode: ImportMode, name: string) => void
  /** Ponto de extensão da Tarefa 6 ("Fatiar no agente" na linha). */
  rowAction?: (row: ImportRow, canSlice: boolean, blockerId: string) => ReactNode
  /** Motivo (ja calculado) pelo qual "Fatiar no agente" esta bloqueado; mostrado uma vez acima da lista. */
  sliceBlocker?: string | null
  /** Link do aviso de perfis, mostrado no fim do motivo. */
  sliceBlockerLink?: BlockerLink | null
  /** Tarefa 6: a linha exata (valores do agente) no lugar da lida. */
  resolveRow?: (row: ImportRow) => ImportRow
  /** Tarefa 6: avisa que a linha foi removida (descarta o job). */
  onRowRemoved?: (id: string) => void
}) {
  const titleId = useId()
  const subtitleId = useId()
  const hintId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  const moreRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [entries, setEntries] = useState<Entry[]>(() => files.map((file) => ({ id: newId(), file, row: null })))
  const [view, setView] = useState<'list' | 'picker'>('list')
  const pickerBtnRef = useRef<HTMLButtonElement>(null)
  const [mode, setMode] = useState<ImportMode>('separate')
  const [itemName, setItemName] = useState<string | null>(null)
  const focusAfterRemove = useRef<number | null>(null)
  const started = useRef(false)

  const read = useCallback(
    (list: Entry[]) => {
      for (const e of list) {
        void readImportFile(e.file, ctx, e.id, printer).then((row) => setEntries((es) => es.map((x) => (x.id === e.id ? { ...x, row } : x))))
      }
    },
    [ctx, printer],
  )
  const [initial] = useState(entries)
  useEffect(() => {
    if (started.current) return
    started.current = true
    read(initial)
  }, [read, initial])

  const firstView = useRef(true)
  useEffect(() => {
    if (firstView.current) {
      firstView.current = false
      return
    }
    if (view === 'picker') titleRef.current?.focus()
    else (pickerBtnRef.current ?? moreRef.current)?.focus()
  }, [view])
  const addFromPicker = (picked: File[]) => {
    const added = picked.map((file) => ({ id: newId(), file, row: null as ImportRow | null }))
    setEntries((es) => [...es, ...added])
    read(added)
    setView('list')
  }

  const rows = entries.map((e) => (e.row ? resolveRow(e.row) : null))
  const loaded = rows.filter((r): r is ImportRow => !!r)
  const loading = entries.length - loaded.length
  const valid = loaded.filter((r) => r.kind !== 'error')
  const showMode = valid.length > 1
  const fallbackName = defaultName.trim() || valid[0]?.name || ''
  const nameValue = itemName ?? fallbackName
  const canSlice = mode === 'separate' || valid.length <= 1

  const patchRow = (id: string, fn: (r: ImportRow) => ImportRow) =>
    setEntries((es) => es.map((e) => (e.id === id && e.row ? { ...e, row: fn(e.row) } : e)))

  const remove = (index: number) => {
    onRowRemoved?.(entries[index].id)
    setEntries((es) => es.filter((_, i) => i !== index))
    focusAfterRemove.current = index
  }
  useEffect(() => {
    const index = focusAfterRemove.current
    if (index === null) return
    focusAfterRemove.current = null
    const buttons = bodyRef.current?.querySelectorAll<HTMLElement>('[data-remove]')
    if (buttons && buttons.length) buttons[Math.min(index, buttons.length - 1)].focus()
    else moreRef.current?.focus()
  }, [entries.length])

  // O leitor de tela só ouve o progresso de 25% em 25% (e o resumo no fim), para não inundar.
  const announced = Math.round((Math.floor((loaded.length * 4) / Math.max(entries.length, 1)) * entries.length) / 4)
  const status = loading > 0 ? `Lendo ${announced} de ${entries.length}…` : importSummary(loaded)
  const blockerId = `${titleId}-blocker`
  const showBlocker = !!sliceBlocker && !!rowAction && canSlice && loaded.some((r) => r.kind === 'model')
  const noneValid = loading === 0 && entries.length > 0 && valid.length === 0

  return (
    <Modal
      labelledBy={titleId}
      describedBy={subtitleId}
      onClose={view === 'picker' ? () => setView('list') : onCancel}
      initialFocus={titleRef}
      className={files.length <= 1 ? 'md:w-[min(720px,calc(100vw-48px))]' : 'md:w-[min(720px,calc(100vw-48px))] lg:w-[min(960px,calc(100vw-64px))]'}
    >
      <div className="flex items-start justify-between gap-3 border-b border-zinc-300 px-4 py-3 dark:border-zinc-700">
        <div className="min-w-0">
          <h2 ref={titleRef} tabIndex={-1} id={titleId} className={`${h2Cls} outline-none`}>{view === 'picker' ? 'Escolher dos recentes' : 'Importar arquivos'}</h2>
          <p id={subtitleId} className="m-0 text-[13px] text-zinc-500">{view === 'picker' ? PICKER_SUBTITLE : `${entries.length} ${entries.length === 1 ? 'arquivo' : 'arquivos'}`}</p>
        </div>
        <button type="button" aria-label={view === 'picker' ? 'Voltar para a lista' : 'Fechar'} className={removeCls} onClick={view === 'picker' ? () => setView('list') : onCancel}>
          <CloseIcon size={16} stroke={2} />
        </button>
      </div>

      {view === 'picker' ? (
        <SlicedPicker actionLabel={(n) => (n <= 1 ? 'Adicionar este arquivo' : `Adicionar ${n} arquivos`)} cancelLabel="Voltar" onCancel={() => setView('list')} onDone={addFromPicker} />
      ) : (
      <>
      <div ref={bodyRef} className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
        {showMode && (
          <fieldset className="m-0 mb-4 min-w-0 border-0 p-0">
            <legend className="mb-1.5 text-[13px] font-medium text-zinc-500">Como adicionar</legend>
            <div className="flex flex-wrap gap-2">
              {(['separate', 'single'] as const).map((value) => (
                <label
                  key={value}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-[10px] border border-zinc-300 px-4 has-[:checked]:border-orange-600 has-[:checked]:bg-orange-50 has-[:checked]:text-zinc-950 has-[:focus-visible]:outline-2 dark:border-zinc-700 dark:has-[:checked]:border-orange-300 dark:has-[:checked]:bg-orange-950 dark:has-[:checked]:text-zinc-100"
                >
                  <input type="radio" name="import-mode" className="size-4 accent-orange-600" checked={mode === value} aria-describedby={`${hintId}-${value}`} onChange={() => setMode(value)} />
                  {value === 'separate' ? 'Itens separados' : 'Um item só'}
                </label>
              ))}
            </div>
            <span id={`${hintId}-separate`} className="sr-only">{HINTS.separate}</span>
            <span id={`${hintId}-single`} className="sr-only">{HINTS.single}</span>
            <p aria-hidden className="mt-1.5 mb-0 text-[12.5px] text-zinc-500">{HINTS[mode]}</p>
            {mode === 'single' && (
              <div className="mt-3 max-w-md">
                <TextInput label="Nome do item" value={nameValue} onChange={setItemName} />
              </div>
            )}
          </fieldset>
        )}

        {entries.length === 0 ? (
          <EmptyState
            action={
              <div className="flex flex-wrap justify-center gap-2">
              <label className={`${secondaryButtonCls} cursor-pointer has-[:focus-visible]:outline-2`}>
                <UploadIcon size={16} stroke={2} />
                Escolher arquivos
                <input
                  ref={moreRef}
                  type="file"
                  multiple
                  accept={IMPORT_ACCEPT}
                  className="sr-only"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files ?? [])
                    e.target.value = ''
                    if (!picked.length) return
                    const added = picked.map((file) => ({ id: newId(), file, row: null as ImportRow | null }))
                    setEntries(added)
                    read(added)
                  }}
                />
              </label>
              <button ref={pickerBtnRef} type="button" className={secondaryButtonCls} onClick={() => setView('picker')}>
                <SlicedIcon size={16} stroke={2} />
                Escolher dos recentes
              </button>
              </div>
            }
          >
            Nenhum arquivo na lista.
          </EmptyState>
        ) : (
          <>
            <div aria-hidden className={`mb-1 hidden gap-x-3 px-4 text-[13px] text-zinc-500 @4xl:grid ${DESKTOP_COLS}`}>
              <span>Nome</span>
              <span>Qtd.</span>
              <span>Filamento</span>
              <span>Peso e tempo</span>
              <span />
            </div>
            {showBlocker && (
              <p id={blockerId} className="m-0 mb-2 text-[12.5px] text-amber-900 dark:text-amber-200">{blockerText(sliceBlocker)}{sliceBlockerLink && <> <ConfigLink link={sliceBlockerLink} /></>}</p>
            )}
            <ul aria-label="Arquivos" className="m-0 list-none divide-y divide-zinc-300 rounded-xl border border-zinc-300 p-0 dark:divide-zinc-700 dark:border-zinc-700">
              {entries.map((e, i) => {
                const row = rows[i]
                const fname = e.file.name
                const removeBtn = (
                  <button type="button" data-remove aria-label={`Remover ${fname} da lista`} className={removeCls} onClick={() => remove(i)}>
                    <CloseIcon size={16} stroke={2} />
                  </button>
                )
                if (row && row.kind === 'error') {
                  return (
                    <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <p className="m-0 truncate font-medium" title={fname}>{fname}</p>
                        <p className={`m-0 mt-1 flex items-center gap-1.5 ${errorCls}`}>
                          <AlertIcon size={16} stroke={2} />
                          {row.message}
                        </p>
                      </div>
                      {removeBtn}
                    </li>
                  )
                }
                const grams = row ? row.materials.reduce((s, m) => s + m.grams, 0) : 0
                return (
                  <li
                    key={e.id}
                    aria-busy={!row || undefined}
                    className={`grid grid-cols-[5.5rem_minmax(0,1fr)_2.75rem] items-start gap-x-3 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_5.5rem_2.75rem] ${DESKTOP_COLS}`}
                  >
                    <div className="col-span-2 min-w-0 md:col-span-1 md:col-start-1 md:row-start-1 @4xl:col-start-1">
                      <span className={captionCls}>Nome</span>
                      <input aria-label={`Nome de ${fname}`} className={inputCls} value={row?.name ?? fname} disabled={!row} onChange={(ev) => patchRow(e.id, (r) => ({ ...r, name: ev.target.value }))} />
                      <p className="m-0 mt-1 truncate text-[12.5px] text-zinc-500" title={fname}>{fname}</p>
                    </div>
                    <div className="col-start-3 row-start-1 md:col-start-3 @4xl:col-start-5">{removeBtn}</div>
                    <div className="col-start-1 row-start-2 md:col-start-2 md:row-start-1 @4xl:col-start-2">
                      <span className={captionCls}>Qtd.</span>
                      <QuantityInput label={`Quantidade de ${fname}`} value={row?.quantity ?? 1} disabled={!row} onChange={(n) => patchRow(e.id, (r) => ({ ...r, quantity: n }))} />
                    </div>
                    <div className="col-span-2 col-start-2 row-start-2 min-w-0 md:col-span-1 md:col-start-1 md:row-start-2 @4xl:col-start-3 @4xl:row-start-1">
                      <span className={captionCls}>Filamento</span>
                      {row && <FilamentSelect row={row} ctx={ctx} describedBy={row.filamentUnmatched ? `${e.id}-nomatch` : undefined} onChange={(fid) => patchRow(e.id, (r) => reestimateRow(r, fid, ctx, printer))} />}
                    </div>
                    <div className="num col-span-3 min-w-0 text-sm md:col-span-2 md:col-start-2 md:row-start-2 @4xl:col-span-1 @4xl:col-start-4 @4xl:row-start-1 @4xl:min-h-[42px] @4xl:leading-[42px]">
                      {row ? (
                        <>
                          <span>{formatG(grams)} · {formatHours(row.hours)}</span>{' '}
                          {row.estimated && <Chip tone="warn">estimado</Chip>}
                          {row.parsed?.toolChanges !== undefined && row.parsed.toolChanges > 0 && <Chip>{toolChangesLabel(row.parsed.toolChanges)}</Chip>}
                          {row.parsed?.toolChanges !== undefined && row.parsed.toolChanges > 0 && <p className="m-0 mt-1 text-[12.5px] leading-snug text-zinc-500">{PURGE_INCLUDED_NOTE}</p>}
                          {row.message && <p className="m-0 mt-1 text-[12.5px] leading-snug text-amber-900 dark:text-amber-200">{row.message}</p>}
                        </>
                      ) : (
                        <span className="text-zinc-500">Lendo…</span>
                      )}
                    </div>
                    {row?.filamentUnmatched && <p id={`${e.id}-nomatch`} className="col-span-3 m-0 text-[12.5px] text-amber-900 md:col-span-2 md:col-start-1 @4xl:col-span-5 dark:text-amber-200">Filamento do arquivo não encontrado — confira.</p>}
                    {row && rowAction && (
                      <div className="col-span-3 md:col-span-2 md:col-start-2 @4xl:col-start-4">{rowAction(row, canSlice, blockerId)}</div>
                    )}
                  </li>
                )
              })}
            </ul>
            <button ref={pickerBtnRef} type="button" className="mt-2 inline-flex min-h-11 items-center rounded text-[13.5px] font-semibold text-orange-700 hover:underline dark:text-orange-300" onClick={() => setView('picker')}>
              + Adicionar dos recentes
            </button>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-300 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] dark:border-zinc-700 md:flex-nowrap">
        <p id={`${titleId}-status`} role="status" className="m-0 w-full min-w-0 text-[13px] text-zinc-500 md:mr-auto md:w-auto md:flex-1">{status}</p>
        <button type="button" className={`${secondaryButtonCls} max-md:flex-none max-md:px-5`} onClick={onCancel}>Cancelar</button>
        <button
          type="button"
          className={`${buttonCls} max-md:flex-1`}
          disabled={loading > 0 || valid.length === 0}
          aria-describedby={noneValid ? `${titleId}-status` : undefined}
          onClick={() => onAdd(loaded, mode, nameValue)}
        >
          Adicionar ao orçamento
        </button>
      </div>
      </>
      )}
    </Modal>
  )
}
