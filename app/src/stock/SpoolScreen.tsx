import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { repo } from '../db/repo'
import type { Filament, Location, Spool, SpoolEvent, SpoolEventKind } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { Field, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { formatG } from './format'
import { SpoolActions } from './SpoolActions'
import { buildSpoolViews } from './stock'
import { deleteSpool, setInitialNetG, setSpoolStatus } from './stockService'

const KIND_LABELS: Record<SpoolEventKind, string> = {
  create: 'Cadastro', weigh: 'Pesagem', consume: 'Consumo', move: 'Movimentação', adjust: 'Ajuste',
}

function eventValue(e: SpoolEvent, locationName: (id: string | null) => string): string {
  switch (e.kind) {
    case 'consume': {
      const d = e.deltaG ?? 0
      return `${d < 0 ? '+' : '−'}${formatG(Math.abs(d))}`
    }
    case 'move':
      return `${locationName(e.fromLocationId)} → ${locationName(e.toLocationId)}`
    default:
      return e.netG !== null ? `= ${formatG(e.netG)}` : ''
  }
}

function SpoolEditForm({ spool, filaments }: { spool: Spool; filaments: Filament[] }) {
  const [dirty, setDirty] = useState<Partial<Spool>>({})
  const [saved, setSaved] = useState(false)
  // Só o que o usuário editou vai para o banco: o resto pode ter mudado (pesagem muda a tara) enquanto o form estava aberto
  const form = { ...spool, ...dirty }
  const patch = (p: Partial<Spool>) => {
    setSaved(false)
    setDirty((d) => ({ ...d, ...p }))
  }
  return (
    <form
      aria-label="Dados do rolo"
      className="grid gap-3 rounded-xl bg-white p-4 shadow-sm md:grid-cols-2 dark:bg-zinc-900"
      onSubmit={(e) => {
        e.preventDefault()
        const { initialNetG, ...rest } = dirty
        const fields = 'code' in rest ? { ...rest, code: (rest.code ?? '').trim() } : rest
        void (async () => {
          if (Object.keys(fields).length) await repo.spools.update(spool.id, (s) => ({ ...s, ...fields }))
          if (initialNetG !== undefined) await setInitialNetG(spool.id, initialNetG)
          setDirty({})
          setSaved(true)
        })()
      }}
    >
      <Field label="Filamento">
        <select className={inputCls} value={form.filamentId} onChange={(e) => patch({ filamentId: e.target.value })}>
          {filaments.filter((f) => !f.archived || f.id === form.filamentId).map((f) => (
            <option key={f.id} value={f.id}>{filamentLabel(f)}</option>
          ))}
        </select>
      </Field>
      <TextInput label="Código" value={form.code} onChange={(code) => patch({ code })} />
      <NumberInput label="Peso líquido inicial (g)" value={form.initialNetG} onChange={(initialNetG) => patch({ initialNetG })} />
      <NumberInput label="Tara (g)" value={form.tareG} onChange={(tareG) => patch({ tareG })} />
      <div className="md:col-span-2">
        <TextInput label="Notas" value={form.notes} onChange={(notes) => patch({ notes })} />
      </div>
      <div className="flex items-center gap-2 md:col-span-2">
        <button className={buttonCls} disabled={!form.code.trim() || form.initialNetG <= 0 || form.tareG < 0}>Salvar</button>
        {saved && <span role="status" className="text-sm text-zinc-500">Salvo</span>}
      </div>
    </form>
  )
}

export function SpoolScreen() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const data = useLiveQuery(async () => {
    const [spool, events, filaments, locations] = await Promise.all([
      repo.spools.get(id), repo.spoolEvents.list(), repo.filaments.list(), repo.locations.list(),
    ])
    return { spool, events: events.filter((e) => e.spoolId === id), filaments, locations }
  }, [id])

  if (!data) return <p>Carregando…</p>
  const { spool, events, filaments, locations } = data
  if (!spool) {
    return (
      <div className="space-y-3">
        <p>Rolo não encontrado.</p>
        <Link to="/estoque" className="text-orange-600 underline">Voltar ao estoque</Link>
      </div>
    )
  }

  const view = buildSpoolViews([spool], events)[0]
  const filament = filaments.find((f) => f.id === spool.filamentId)
  const locationName = (lid: string | null) => locations.find((l: Location) => l.id === lid)?.name ?? '—'
  const history = [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.updatedAt.localeCompare(a.updatedAt))

  return (
    <div className="space-y-4">
      <Link to="/estoque" className="text-sm text-orange-600 underline">← Estoque</Link>
      <header className="flex items-center gap-3">
        <span aria-hidden className="h-8 w-8 shrink-0 rounded-full border border-zinc-300" style={{ background: filament?.colorHex ?? '#999999' }} />
        <div>
          <h1 className="text-xl font-bold">{spool.code} · {filament ? filamentLabel(filament) : 'Filamento removido'}</h1>
          <p className="text-zinc-500">
            {locationName(spool.locationId)} · {formatG(view.remainingG)} de {formatG(spool.initialNetG)}
            {spool.status === 'empty' && ' · vazio'}
            {spool.status === 'archived' && ' · arquivado'}
          </p>
        </div>
      </header>
      <SpoolActions view={view} locations={locations} />
      <SpoolEditForm key={spool.id} spool={spool} filaments={filaments} />
      <section aria-label="Histórico" className="space-y-2">
        <h2 className="font-semibold">Histórico</h2>
        <ul className="space-y-1">
          {history.map((e) => (
            <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 rounded-lg bg-white p-2 text-sm shadow-sm dark:bg-zinc-900">
              <span className="text-zinc-500">{new Date(e.at).toLocaleString('pt-BR')}</span>
              <span className="font-medium">{KIND_LABELS[e.kind]}</span>
              <span>{eventValue(e, locationName)}</span>
              {e.note && <span className="text-zinc-500">{e.note}</span>}
              {e.projectId && <Link to={`/projeto/${e.projectId}`} className="text-orange-600 underline">projeto</Link>}
            </li>
          ))}
        </ul>
      </section>
      <div className="flex flex-wrap gap-2">
        {spool.status === 'empty' ? (
          <button type="button" className={secondaryButtonCls} onClick={() => void setSpoolStatus(spool.id, 'active')}>Reativar</button>
        ) : (
          <button type="button" className={secondaryButtonCls} disabled={spool.status !== 'active'} onClick={() => void setSpoolStatus(spool.id, 'empty')}>Marcar vazio</button>
        )}
        {spool.status === 'archived' ? (
          <button type="button" className={secondaryButtonCls} onClick={() => void setSpoolStatus(spool.id, 'active')}>Reativar</button>
        ) : (
          <button type="button" className={secondaryButtonCls} onClick={() => void setSpoolStatus(spool.id, 'archived')}>Arquivar</button>
        )}
        {confirming ? (
          <>
            <button
              type="button"
              className={buttonCls}
              onClick={() => void deleteSpool(spool.id).then(() => navigate('/estoque'))}
            >
              Confirmar exclusão
            </button>
            <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(false)}>Cancelar</button>
          </>
        ) : (
          <button type="button" className={secondaryButtonCls} onClick={() => setConfirming(true)}>Excluir</button>
        )}
      </div>
    </div>
  )
}
