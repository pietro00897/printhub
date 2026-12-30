import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useSync } from '../app/syncContext'
import { getDeviceId } from '../db/device'
import { repo } from '../db/repo'
import { PROJECT_STATUS_LABELS, FROZEN_PROJECT_STATUSES, type Project, type ProjectStatus } from '../domain/types'
import { removeProjectFiles } from '../files/fileStore'
import { useQuoteContext } from '../quote/useQuoteContext'
import { Field, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { PageHeader, errorCls, noticeCls } from '../ui/layout'
import { FilesGallery, type PartUpload } from './FilesGallery'
import { PartsList } from './PartsList'
import { ProjectSummary } from './ProjectSummary'
import { projectBreakdown, setProjectStatus } from './record'

// Salva só no blur, para não gravar a cada tecla. Ressincroniza se o valor externo mudar.
function BlurText(props: { label: string; value: string; multiline?: boolean; onCommit: (v: string) => void }) {
  const [text, setText] = useState(props.value)
  const [seen, setSeen] = useState(props.value)
  if (seen !== props.value) {
    setSeen(props.value)
    setText(props.value)
  }
  const common = {
    className: inputCls,
    value: text,
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: () => {
      if (text !== props.value) props.onCommit(text)
    },
  }
  return <Field label={props.label}>{props.multiline ? <textarea rows={3} {...common} /> : <input {...common} />}</Field>
}

export function ProjectScreen() {
  const id = useParams().id ?? ''
  const project = useLiveQuery(async () => (await repo.projects.get(id)) ?? null, [id])
  // O orçamento de origem pode ter sido excluído: aí o link some.
  const quoteId = project?.quoteId ?? null
  const sourceQuoteExists = useLiveQuery(async () => (quoteId ? !!(await repo.quotes.get(quoteId)) : false), [quoteId]) ?? false
  const ctx = useQuoteContext()
  const { requestSync } = useSync()
  const navigate = useNavigate()
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const [freezeError, setFreezeError] = useState(false)
  const [partUpload, setPartUpload] = useState<PartUpload | null>(null)
  useEffect(() => { void getDeviceId().then(setDeviceId) }, [])

  if (project === undefined || !ctx || !deviceId) return <p>Carregando…</p>
  if (project === null) return <p>Projeto não encontrado.</p>

  // Todo edit é um patch aplicado à linha mais recente, nunca a uma cópia de render.
  const save = (patch: (current: Project) => Project) => repo.projects.update(id, patch).then(() => requestSync())
  const changeStatus = (status: ProjectStatus) => {
    setFreezeError(false)
    let failed = false
    void save((cur) => {
      const next = setProjectStatus(cur, status, ctx)
      failed = next === null
      return next ?? cur
    }).then(() => { if (failed) setFreezeError(true) })
  }
  const frozen = FROZEN_PROJECT_STATUSES.includes(project.status)
  const breakdown = projectBreakdown(project, ctx)

  return (
    <div className="space-y-5">
      <PageHeader title={project.name || 'Sem nome'} />

      <div className="grid gap-x-4 gap-y-3 md:grid-cols-2">
        <BlurText key={`name-${project.id}`} label="Nome" value={project.name} onCommit={(name) => void save((cur) => ({ ...cur, name }))} />
        <BlurText key={`customer-${project.id}`} label="Cliente" value={project.customer} onCommit={(customer) => void save(({ clientId: _old, ...cur }) => ({ ...cur, customer }))} />
        <Field label="Status">
          <select
            className={inputCls}
            value={project.status}
            onChange={(e) => changeStatus(e.target.value as ProjectStatus)}
          >
            {Object.entries(PROJECT_STATUS_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </Field>
        <Field label="Prazo">
          <input
            type="date"
            className={inputCls}
            value={project.dueDate ?? ''}
            onChange={(e) => {
              const dueDate = e.target.value || null
              void save((cur) => ({ ...cur, dueDate }))
            }}
          />
        </Field>
        <div className="md:col-span-2">
          <BlurText key={`notes-${project.id}`} label="Notas" multiline value={project.notes} onCommit={(notes) => void save((cur) => ({ ...cur, notes }))} />
        </div>
      </div>

      {freezeError && (
        <p role="alert" className={errorCls}>Não foi possível congelar: confira o canal de venda e a comissão em Config.</p>
      )}

      {frozen && (
        <div role="status" className={noticeCls}>
          Projeto {PROJECT_STATUS_LABELS[project.status].toLowerCase()}: valores congelados. Mude o status para editar.
        </div>
      )}

      <fieldset disabled={frozen} className="space-y-4">
        <PartsList
          projectId={project.id}
          frozen={frozen}
          parts={project.parts}
          ctx={ctx}
          breakdown={breakdown}
          files={project.files}
          onAttach={(partId, files) => setPartUpload({ nonce: Date.now(), partId, files })}
          onChange={(patch) => void save(patch)}
        />
        <ProjectSummary project={project} ctx={ctx} breakdown={breakdown} frozen={frozen} onChange={(patch) => void save(patch)} />
      </fieldset>

      <FilesGallery project={project} deviceId={deviceId} disabled={frozen} ctx={ctx} partUpload={partUpload} onChange={save} />

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-300 pt-5 dark:border-zinc-700">
        {project.quoteId && sourceQuoteExists && (
          <Link to={`/orcamento/${project.quoteId}`} className={secondaryButtonCls}>Abrir orçamento de origem</Link>
        )}
        {confirmingDelete ? (
          <>
            <button
              type="button"
              className={buttonCls}
              onClick={() => {
                void (async () => {
                  await removeProjectFiles(project.id)
                  await repo.projects.remove(project.id)
                  void requestSync()
                  navigate('/projetos')
                })()
              }}
            >
              Confirmar
            </button>
            <button type="button" className={secondaryButtonCls} onClick={() => setConfirmingDelete(false)}>Cancelar</button>
          </>
        ) : (
          <button type="button" className={secondaryButtonCls} onClick={() => setConfirmingDelete(true)}>Excluir projeto</button>
        )}
      </div>
    </div>
  )
}
