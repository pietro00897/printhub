import { useState } from 'react'
import { formatHours, parseHoursInput } from '../domain/duration'
import type { Part } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS } from '../parser/types'
import type { QuoteContext } from '../quote/form'
import { MaterialsEditor } from '../quote/MaterialsEditor'
import { ConnectedSlicePanel } from '../slice/SlicePanel'
import { DurationInput } from '../ui/DurationInput'
import { Field, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { focusFirstInvalid } from '../ui/formValidity'
import { errorCls, noticeCls, surfaceCls } from '../ui/layout'
import { partFromParsed } from './record'
import { DraftNotice } from '../draft/DraftNotice'
import { useDraft } from '../draft/useDraft'

export function PartForm({ part, ctx, onSave, onCancel, onAttachOutput, projectId }: {
  part: Part
  ctx: QuoteContext
  onSave: (p: Part) => void
  onCancel: () => void
  onAttachOutput?: (file: File) => Promise<void>
  /** Quando vem de um projeto: o "Imprimir em…" do fatiamento marca esta peça como Imprimindo. */
  projectId?: string
}) {
  const { value: form, setValue: setForm, recovered, clear, discard } = useDraft(`part:${part.id}`, () => ({ draft: part, hoursText: part.printHours > 0 ? formatHours(part.printHours) : '' }))
  const { draft, hoursText } = form
  const setDraft: (next: Part | ((d: Part) => Part)) => void = (next) => setForm((f) => ({ ...f, draft: typeof next === 'function' ? next(f.draft) : next }))
  const setHoursText = (t: string) => setForm((f) => ({ ...f, hoursText: t }))
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [sliceFile, setSliceFile] = useState<File | null>(null)
  const slicePrinter = ctx.printers.find((p) => p.id === draft.printerId) ?? ctx.printers[0]
  const hoursInvalid = hoursText.trim() !== '' && parseHoursInput(hoursText) === undefined
  const invalid = !draft.name.trim() || draft.quantity < 1 || hoursInvalid

  function applyParsed(parsed: ParsedSlice) {
    setDraft((d) => partFromParsed(d, parsed, ctx))
    if (parsed.hours !== undefined) setHoursText(formatHours(parsed.hours))
    setWarnings(parsed.warnings)
  }

  async function onFile(file: File) {
    setError(null)
    setSliceFile(null)
    try {
      // STL e 3MF sem fatiamento seguem para o agente em vez de preencher a peça.
      if (file.name.toLowerCase().endsWith('.stl')) {
        setSliceFile(file)
        setWarnings([])
        return
      }
      const parsed = await parseSlicedFile(file)
      if (parsed.warnings.includes('not-sliced')) {
        setSliceFile(file)
        setWarnings([])
        return
      }
      applyParsed(parsed)
    } catch {
      setError('Não foi possível ler o arquivo.')
    }
  }

  return (
    <form
      aria-label="Peça"
      className={`space-y-4 p-4 ${surfaceCls}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (hoursInvalid || focusFirstInvalid(e.currentTarget)) return
        clear()
        onSave({ ...draft, printHours: parseHoursInput(hoursText) ?? 0 })
      }}
    >
      <DraftNotice recovered={recovered} onDiscard={() => { discard(); onCancel() }} />
      <label className="block cursor-pointer rounded-xl border-[1.5px] border-dashed border-zinc-400 p-3 text-center text-sm text-zinc-500 transition-colors duration-150 hover:border-orange-600 hover:bg-orange-600/5 focus-within:border-bed-top dark:border-zinc-600 dark:focus-within:border-orange-300 dark:hover:border-orange-300">
        Preencher com arquivo fatiado (.gcode, .3mf, .gx) ou .stl para fatiar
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
      {error && <p role="alert" className={errorCls}>{error}</p>}
      {warnings.length > 0 && (
        <ul className={noticeCls}>
          {warnings.map((w) => <li key={w}>{PARSE_WARNING_LABELS[w] ?? w}</li>)}
        </ul>
      )}
      {sliceFile && slicePrinter && (
        <ConnectedSlicePanel
          key={`${sliceFile.name}-${sliceFile.size}`}
          file={sliceFile}
          printer={slicePrinter}
          onResult={(r) => applyParsed(r.parsed)}
          onAttachOutput={onAttachOutput}
          printContext={projectId ? { projectId, partId: part.id } : undefined}
        />
      )}
      <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
        <TextInput label="Nome da peça" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
        <Field label="Impressora">
          <select className={inputCls} value={draft.printerId} onChange={(e) => setDraft({ ...draft, printerId: e.target.value })}>
            {!ctx.printers.some((p) => p.id === draft.printerId) && <option value={draft.printerId} disabled>{draft.printerId ? 'Impressora removida: escolha outra' : 'Escolha a impressora'}</option>}
            {ctx.printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <DurationInput value={hoursText} onChange={setHoursText} />
        <NumberInput label="Quantidade" min={1} value={draft.quantity} onChange={(n) => setDraft({ ...draft, quantity: Math.round(n) })} />
        <NumberInput label="Reimpressões" min={0} value={draft.reprints} onChange={(n) => setDraft({ ...draft, reprints: Math.max(0, Math.round(n)) })} />
      </div>
      <MaterialsEditor materials={draft.materials} filaments={ctx.filaments} quantity={draft.quantity + draft.reprints} onChange={(materials) => setDraft({ ...draft, materials })} />
      <div className="flex flex-wrap items-center gap-2">
        <button className={buttonCls} disabled={invalid} aria-describedby={invalid ? 'part-save-hint' : undefined}>Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={() => { discard(); onCancel() }}>Cancelar</button>
        {invalid && <p id="part-save-hint" className="text-sm text-zinc-500">Informe o nome e uma quantidade maior que zero.</p>}
      </div>
    </form>
  )
}
