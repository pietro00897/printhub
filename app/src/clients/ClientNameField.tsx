import { useId, useMemo, useState, type KeyboardEvent } from 'react'
import type { Client } from '../domain/types'
import { inputCls } from '../ui/fields'
import { findClientByName, suggestClients, useClients } from './clients'
import { whatsappNumber } from './phone'

/**
 * Campo "Cliente" do orçamento com sugestões dos clientes cadastrados (combobox acessível:
 * setas escolhem, Enter confirma, Esc fecha). Guarda só o nome; a ligação com o cliente é feita ao salvar.
 */
export function ClientNameField({ label, value, onChange }: { label: string; value: string; onChange: (name: string) => void }) {
  const clients = useClients()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const noteId = useId()
  const options = useMemo(() => (open ? suggestClients(clients ?? [], value) : []), [clients, value, open])
  const expanded = options.length > 0
  const current = active >= 0 && active < options.length ? active : -1
  const known = clients && value.trim() ? findClientByName(clients, value) : undefined
  const note = known ? (whatsappNumber(known.phone) ? `WhatsApp de ${known.name} salvo: o envio abre a conversa direto.` : '') : ''

  const pick = (c: Client) => {
    onChange(c.name)
    setOpen(false)
    setActive(-1)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!open) {
        setOpen(true)
        setActive(e.key === 'ArrowDown' ? 0 : -1)
        e.preventDefault()
        return
      }
      if (!expanded) return
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      // -1 = nenhuma (volta ao texto digitado); passa da última para nenhuma e da nenhuma para a primeira
      const n = options.length
      setActive((i) => {
        const from = i >= n ? -1 : i
        const next = from + step
        return next >= n ? -1 : next < -1 ? n - 1 : next
      })
    } else if (e.key === 'Enter' && expanded && current >= 0) {
      e.preventDefault()
      pick(options[current])
    } else if (e.key === 'Escape' && expanded) {
      e.preventDefault()
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div className="relative">
      <label className="block space-y-1">
        <span className="text-[13px] font-medium text-zinc-500">{label}</span>
        <input
          className={inputCls}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={current >= 0 ? `${listId}-${current}` : undefined}
          aria-describedby={note ? noteId : undefined}
          autoComplete="off"
          value={value}
          onChange={(e) => {
            onChange(e.target.value)
            setOpen(true)
            setActive(-1)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
      </label>
      <ul
        id={listId}
        role="listbox"
        aria-label="Clientes cadastrados"
        hidden={!expanded}
        className="absolute inset-x-0 top-full z-20 m-0 mt-1 max-h-64 list-none overflow-y-auto rounded-lg border border-zinc-300 bg-white p-1 dark:border-zinc-700 dark:bg-zinc-900"
      >
        {options.map((c, i) => (
          <li
            key={c.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === current}
            className={`flex min-h-11 cursor-pointer items-center rounded-md px-3 py-2 ${i === current ? 'bg-zinc-900/[0.06] dark:bg-white/[0.08]' : 'hover:bg-zinc-900/[0.04] dark:hover:bg-white/[0.05]'}`}
            // mousedown sem perder o foco do campo (o blur fecharia a lista antes do clique)
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(c)}
          >
            <span className="min-w-0 truncate">{c.name}</span>
          </li>
        ))}
      </ul>
      {note && <p id={noteId} className="mt-1 text-[12.5px] text-zinc-500">{note}</p>}
    </div>
  )
}
