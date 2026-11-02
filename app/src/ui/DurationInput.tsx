import { useId } from 'react'
import { formatHours, parseHoursInput } from '../domain/duration'
import { inputCls } from './fields'

export function DurationInput({
  label = 'Tempo de impressão',
  value,
  onChange,
  highlight,
  estimated,
}: {
  label?: string
  value: string
  onChange: (text: string) => void
  highlight?: boolean
  estimated?: boolean
}) {
  const helpId = useId()
  const empty = value.trim() === ''
  const hours = empty ? undefined : parseHoursInput(value)
  const invalid = !empty && hours === undefined
  return (
    <div className={highlight ? 'rounded-lg p-1 ring-2 ring-amber-400' : ''}>
      <label className="block space-y-1">
        <span className="text-[13px] font-medium text-zinc-500">{`${label} (ex.: 4h20)`}</span>
        <input
          className={inputCls}
          type="text"
          inputMode="text"
          autoComplete="off"
          placeholder="4h20"
          value={value}
          aria-invalid={invalid || undefined}
          aria-describedby={helpId}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <p id={helpId} className={`mt-1 text-[12.5px] ${invalid ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'}`}>
        {empty
          ? 'Também vale 37min ou 1:22'
          : invalid
            ? 'Não entendi. Use 4h20, 37min ou 1:22.'
            : `= ${formatHours(hours as number)}${estimated ? ' (estimado)' : ''}`}
      </p>
    </div>
  )
}
