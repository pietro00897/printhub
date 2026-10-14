import { useState } from 'react'
import { formatHours, parseHoursInput } from '../domain/duration'
import type { Part } from '../domain/types'
import type { ParsedSlice } from '../parser/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS } from '../parser/types'
import type { QuoteContext } from '../quote/form'
import { MaterialsEditor } from '../quote/MaterialsEditor'
import { ConnectedSlicePanel } from '../slice/SlicePanel'
import { Field, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { partFromParsed } from './record'

export function PartForm({ part, ctx, onSave, onCancel, onAttachOutput, projectId }: {
  part: Part
  ctx: QuoteContext
  onSave: (p: Part) => void
  onCancel: () => void
  onAttachOutput?: (file: File) => Promise<void>
  /** Quando vem de um projeto: o "Imprimir em…" do fatiamento marca esta peça como Imprimindo. */
  projectId?: string
}) {
  const [draft, setDraft] = useState<Part>(part)
  const [hoursText, setHoursText] = useState(part.printHours > 0 ? formatHours(part.printHours) : '')
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [sliceFile, setSliceFile] = useState<File | null>(null)
  const slicePrinter = ctx.printers.find((p) => p.id === draft.printerId) ?? ctx.printers[0]
  const hoursInvalid = hoursText.trim() !== '' && parseHoursInput(hoursText) === undefined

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
      className="space-y-3 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900"
      onSubmit={(e) => {
        e.preventDefault()
        if (hoursInvalid) return
        onSave({ ...draft, printHours: parseHoursInput(hoursText) ?? 0 })
      }}
    >
      <label className="block cursor-pointer rounded-xl border-2 border-dashed border-zinc-300 p-3 text-center text-sm dark:border-zinc-700">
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
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {warnings.length > 0 && (
        <ul className="text-sm text-amber-700">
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
      <div className="grid gap-3 md:grid-cols-2">
        <TextInput label="Nome da peça" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
        <Field label="Impressora">
          <select className={inputCls} value={draft.printerId} onChange={(e) => setDraft({ ...draft, printerId: e.target.value })}>
            {ctx.printers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <TextInput label="Tempo de impressão" placeholder="4h20" value={hoursText} onChange={setHoursText} />
        {hoursInvalid && <p role="alert" className="text-sm text-red-600 md:col-span-2">Tempo inválido. Ex.: 2h30</p>}
        <NumberInput label="Quantidade" value={draft.quantity} onChange={(n) => setDraft({ ...draft, quantity: Math.round(n) })} />
        <NumberInput label="Reimpressões" value={draft.reprints} onChange={(n) => setDraft({ ...draft, reprints: Math.max(0, Math.round(n)) })} />
      </div>
      <MaterialsEditor materials={draft.materials} filaments={ctx.filaments} quantity={draft.quantity + draft.reprints} onChange={(materials) => setDraft({ ...draft, materials })} />
      <div className="flex gap-2">
        <button className={buttonCls} disabled={!draft.name.trim() || draft.quantity < 1 || hoursInvalid} title="Informe o nome e uma quantidade maior que zero">Salvar</button>
        <button type="button" className={secondaryButtonCls} onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  )
}
