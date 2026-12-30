import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { repo } from '../db/repo'
import type { Filament, Location, Spool, SpoolEvent, SpoolEventKind } from '../domain/types'
import { filamentLabel } from '../quote/form'
import { Field, MoneyInput, NumberInput, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { focusFirstInvalid } from '../ui/formValidity'
import { Swatch, WeightBar, h1Cls, listCls, rowCls, surfaceCls, SectionTitle } from '../ui/layout'
import { ChevronLeftIcon } from '../ui/icons'
import { formatG } from './format'
import { SpoolActions } from './SpoolActions'
import { buildSpoolViews, defaultSpoolPriceCents, spoolCentsPerGram } from './stock'
import { formatBRL } from '../domain/money'
import { deleteSpool, setInitialNetG, setSpoolStatus } from './stockService'
import { DraftNotice } from '../draft/DraftNotice'
import { useDraft } from '../draft/useDraft'
import { sortFilaments } from '../filaments/sort'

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
  const { value: dirty, setValue: setDirty, recovered, discard } = useDraft<Partial<Spool>>(`spool:${spool.id}`, () => ({}))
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
      className={`grid gap-x-4 gap-y-3 p-4 md:grid-cols-2 ${surfaceCls}`}
      onSubmit={(e) => {
        e.preventDefault()
        if (focusFirstInvalid(e.currentTarget)) return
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
      <div className="md:col-span-2 empty:hidden"><DraftNotice recovered={recovered} onDiscard={discard} /></div>
      <Field label="Filamento">
        <select className={inputCls} value={form.filamentId} onChange={(e) => patch({ filamentId: e.target.value })}>
          {sortFilaments(filaments.filter((f) => !f.archived || f.id === form.filamentId)).map((f) => (
            <option key={f.id} value={f.id}>{filamentLabel(f)}</option>
          ))}
        </select>
      </Field>
      <TextInput label="Código" value={form.code} onChange={(code) => patch({ code })} />
      <NumberInput label="Peso líquido inicial (g)" min={1} value={form.initialNetG} onChange={(initialNetG) => patch({ initialNetG })} />
      <NumberInput label="Tara (g)" min={0} value={form.tareG} onChange={(tareG) => patch({ tareG })} />
      <MoneyInput
        label="Preço pago por este rolo (R$)"
        min={0}
        cents={form.pricePaidCents ?? defaultSpoolPriceCents(filaments.find((f) => f.id === form.filamentId), form.initialNetG)}
        help={form.pricePaidCents === undefined ? 'Sem preço próprio: usa o preço do catálogo.' : undefined}
        onChange={(pricePaidCents) => patch({ pricePaidCents })}
      />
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
        <Link to="/estoque" className="text-orange-700 dark:text-orange-300 underline">Voltar ao estoque</Link>
      </div>
    )
  }

  const view = buildSpoolViews([spool], events)[0]
  const filament = filaments.find((f) => f.id === spool.filamentId)
  const locationName = (lid: string | null) => locations.find((l: Location) => l.id === lid)?.name ?? '—'
  const history = [...events].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.updatedAt.localeCompare(a.updatedAt))

  return (
    <div className="space-y-5">
      <Link to="/estoque" className="text-sm text-orange-700 dark:text-orange-300 underline inline-flex items-center gap-1"><ChevronLeftIcon size={16} />Estoque</Link>
      <header className="flex items-start gap-3 pt-1">
        <div className="pt-1"><Swatch color={filament?.colorHex ?? '#999999'} size={32} /></div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h1 className={h1Cls}>{spool.code} · {filament ? filamentLabel(filament) : 'Filamento removido'}</h1>
          <p className="text-zinc-500">
            {locationName(spool.locationId)} · <span className="num">{formatG(view.remainingG)} de {formatG(spool.initialNetG)}</span>
            {spool.status === 'empty' && ' · vazio'}
            {spool.status === 'archived' && ' · arquivado'}
          </p>
          <p className="num m-0 text-sm text-zinc-500" data-testid="spool-cost">
            {formatBRL(spoolCentsPerGram(spool, filament) * 1000)}/kg · vale {formatBRL(view.remainingG * spoolCentsPerGram(spool, filament))}
          </p>
          <div className="max-w-xs">
            <WeightBar pct={Math.round(view.pct * 100)} color={filament?.colorHex ?? '#999999'} label={`Restante ${spool.code}`} />
          </div>
        </div>
      </header>
      {/* igual à lista: pesar, consumir e mover só para rolo ativo */}
      {spool.status === 'active' && <SpoolActions view={view} locations={locations} />}
      <SpoolEditForm key={spool.id} spool={spool} filaments={filaments} />
      <section aria-label="Histórico" className="space-y-2">
        <SectionTitle>Histórico</SectionTitle>
        <ul className={listCls}>
          {history.map((e) => (
            <li key={e.id} className={`${rowCls} flex flex-wrap items-baseline gap-x-3 py-2 text-sm`}>
              <span className="num text-zinc-500">{new Date(e.at).toLocaleString('pt-BR')}</span>
              <span className="font-medium">{KIND_LABELS[e.kind]}</span>
              <span className="num">{eventValue(e, locationName)}</span>
              {e.note && <span className="text-zinc-500">{e.note}</span>}
              {e.projectId && <Link to={`/projeto/${e.projectId}`} className="text-orange-700 dark:text-orange-300 underline">projeto</Link>}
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
