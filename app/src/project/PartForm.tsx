import { useState } from 'react'
import { formatHours, parseHoursInput } from '../domain/duration'
import type { Part } from '../domain/types'
import { parseSlicedFile } from '../parser/parseSlicedFile'
import { PARSE_WARNING_LABELS } from '../parser/types'
import type { QuoteContext } from '../quote/form'
import { MaterialsEditor } from '../quote/MaterialsEditor'
import { Field, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { partFromParsed } from './record'

export function PartForm({ part, ctx, onSave, onCancel }: { part: Part; ctx: QuoteContext; onSave: (p: Part) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Part>(part)
  const [hoursText, setHoursText] = useState(part.printHours > 0 ? formatHours(part.printHours) : '')
  const [warnings, setWarnings] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const hoursInvalid = hoursText.trim() !== '' && parseHoursInput(hoursText) === undefined

  async function onFile(file: File) {
    setError(null)
    try {
      const parsed = await parseSlicedFile(file)
      const next = partFromParsed(draft, parsed, ctx)
      setDraft(next)
      if (parsed.hours !== undefined) setHoursText(formatHours(parsed.hours))
      setWarnings(parsed.warnings)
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
        Preencher com arquivo fatiado (.gcode, .3mf, .gx)
        <input
          type="file"
          aria-label="Arquivo fatiado"
          accept=".gcode,.gco,.3mf,.gx"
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
