import { useEffect, useId, useRef, useState } from 'react'
import { Modal } from '../ui/Modal'
import { buttonCls, secondaryButtonCls } from '../ui/fields'
import { AlertIcon, CloseIcon } from '../ui/icons'
import { h2Cls } from '../ui/layout'
import { removeCls } from '../ui/rowParts'
import { SlicedFileRow } from './SlicedFileRow'
import { SlicedNotice, SlicedStates } from './SlicedStates'
import { downloadSlicedFile, slicedDisplayName, type SlicedFile } from './slicedClient'
import { chooseLabel, PICKER_SUBTITLE } from './pickerText'
import { useSlicedFiles, type UseSlicedFiles } from './useSlicedFiles'

type Phase =
  | { kind: 'idle' }
  | { kind: 'downloading'; done: number; total: number; current: string | null }
  | { kind: 'failed'; failed: string[]; total: number }


const selectedText = (n: number) => (n === 0 ? 'Nenhum selecionado.' : n === 1 ? '1 selecionado.' : `${n} selecionados.`)

/**
 * Lista selecionável de fatiados (a linha inteira marca) + barra de ação: contagem, baixar e entregar.
 * `dialog` devolve corpo e rodapé para dentro de um Modal; `bar` é a lista com barra fixa (tela "Fatiados recentes").
 * Falha de download: "Tentar de novo" baixa só os que falharam; "Continuar com N" segue com os já baixados.
 */
export function SlicedPicker(props: PickerProps) {
  return <SlicedPickerView sliced={useSlicedFiles()} {...props} />
}

type PickerProps = {
  /** Texto do botão principal pela quantidade marcada (com 0 ele fica desabilitado). */
  actionLabel: (count: number) => string
  /** Só no `dialog`: "Cancelar" ou "Voltar". */
  cancelLabel?: string
  onCancel?: () => void
  /** Recebe os arquivos baixados, na ordem da lista. */
  onDone: (files: File[]) => void
  variant?: 'dialog' | 'bar'
  clearLabel?: string
  /** Só no `bar`: complemento do status com 2 ou mais marcados (ex.: "cada um vira um item"). */
  multiHint?: string
  /** Avisa quando começa ou termina um download (a tela desabilita "Atualizar" enquanto baixa). */
  onBusyChange?: (busy: boolean) => void
}

/** Igual ao `SlicedPicker`, com a lista (hook) vinda de fora: a tela precisa de "Atualizar" no cabeçalho. */
export function SlicedPickerView({
  sliced,
  actionLabel,
  cancelLabel,
  onCancel,
  onDone,
  variant = 'dialog',
  clearLabel = 'Limpar',
  multiHint,
  onBusyChange,
}: PickerProps & { sliced: UseSlicedFiles }) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const downloaded = useRef(new Map<string, File>())
  const [okIds, setOkIds] = useState<ReadonlySet<string>>(new Set())
  const alive = useRef(true)
  const firstRef = useRef<HTMLInputElement>(null)
  const mainRef = useRef<HTMLButtonElement>(null)
  const statusId = useId()
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  // O botão principal fica desabilitado durante o download e perde o foco: na falha, ele volta para "Tentar de novo".
  const failedNow = phase.kind === 'failed'
  useEffect(() => {
    if (failedNow) mainRef.current?.focus()
  }, [failedNow])

  const chosen = sliced.files.filter((f) => selected.has(f.id))
  const busy = phase.kind === 'downloading'
  useEffect(() => {
    onBusyChange?.(busy)
  }, [busy, onBusyChange])
  const failedIds = phase.kind === 'failed' ? phase.failed : []

  const toggle = (id: string) => {
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    if (phase.kind === 'failed') setPhase({ kind: 'idle' })
  }

  const finish = (list: SlicedFile[]) => {
    const files = list.map((f) => downloaded.current.get(f.id)).filter((f): f is File => !!f)
    onDone(files)
  }

  async function run(list: SlicedFile[], all: SlicedFile[]) {
    const pending = list.filter((f) => !downloaded.current.has(f.id))
    const failed: string[] = []
    let done = 0
    for (const f of pending) {
      if (!alive.current) return
      setPhase({ kind: 'downloading', done, total: pending.length, current: f.id })
      try {
        downloaded.current.set(f.id, await downloadSlicedFile(f))
        if (alive.current) setOkIds(new Set(downloaded.current.keys()))
      } catch {
        failed.push(f.id)
      }
      done++
    }
    if (!alive.current) return
    if (failed.length) setPhase({ kind: 'failed', failed, total: all.length })
    else {
      setPhase({ kind: 'idle' })
      finish(all)
    }
  }

  const retryList = phase.kind === 'failed' ? chosen.filter((f) => phase.failed.includes(f.id)) : chosen
  const okFiles = chosen.filter((f) => okIds.has(f.id))
  const failedMsg = phase.kind === 'failed' ? `Não consegui baixar ${phase.failed.length} de ${phase.total} ${phase.total === 1 ? 'arquivo' : 'arquivos'}. Confira a internet.` : null

  const list = sliced.status === 'ready' && (
    <>
      {sliced.staleReason && <div className="mb-3"><SlicedNotice kind={sliced.staleReason} error={sliced.error} reload={sliced.reload} /></div>}
      <ul aria-label="Fatiados" aria-busy={busy || undefined} className="m-0 list-none divide-y divide-zinc-300 rounded-xl border border-zinc-300 p-0 dark:divide-zinc-700 dark:border-zinc-700">
        {sliced.files.map((f, i) => {
          const isCurrent = phase.kind === 'downloading' && phase.current === f.id
          const isFailed = failedIds.includes(f.id)
          return (
            <li key={f.id}>
              <label className="block cursor-pointer has-[:checked]:bg-orange-50 has-[:disabled]:cursor-not-allowed has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 dark:has-[:checked]:bg-orange-950/60">
                <SlicedFileRow
                  file={f}
                  thumbUrl={sliced.thumbs.get(f.id)}
                  leading={
                    <input
                      ref={i === 0 ? firstRef : undefined}
                      type="checkbox"
                      aria-label={slicedDisplayName(f)}
                      className="mt-0.5 size-5 shrink-0 accent-orange-600"
                      checked={selected.has(f.id)}
                      disabled={busy}
                      onChange={() => toggle(f.id)}
                    />
                  }
                  note={
                    isCurrent ? (
                      <p className="mt-0.5 text-[13px] text-zinc-700 dark:text-zinc-300">Baixando…</p>
                    ) : isFailed ? (
                      <p className="mt-0.5 flex items-center gap-1 text-[13px] text-danger"><AlertIcon size={14} stroke={2} />Não consegui baixar.</p>
                    ) : null
                  }
                />
              </label>
            </li>
          )
        })}
      </ul>
      {sliced.files.length >= 50 && <p className="mt-2 mb-0 text-[13px] text-zinc-500">Mostrando os 50 mais recentes.</p>}
    </>
  )

  const body = (
    <>
      {list}
      <SlicedStates status={sliced.status} error={sliced.error} reload={sliced.reload} short={variant === 'dialog'} />
    </>
  )

  const count = chosen.length
  const mainLabel = busy ? `Baixando ${Math.min(phase.done + 1, phase.total)} de ${phase.total}…` : failedMsg ? 'Tentar de novo' : actionLabel(count)
  const bar = (
    <>
      <div className="w-full min-w-0 text-[13px] md:w-auto md:flex-1 md:basis-48">
        <p id={statusId} role="status" className="m-0 text-zinc-500">{variant === 'bar' ? selectedText(count).replace(/[.]$/, '') + (count >= 2 && multiHint ? ` · ${multiHint}` : '') : selectedText(count)}</p>
        {failedMsg && <p role="alert" className="m-0 mt-0.5 text-danger">{failedMsg}</p>}
      </div>
      <div className="ml-auto flex flex-wrap gap-2 max-md:w-full">
      {variant === 'bar' && count > 0 && !busy && (
        <button type="button" className={secondaryButtonCls} onClick={() => { setSelected(new Set()); setPhase({ kind: 'idle' }); firstRef.current?.focus() }}>{clearLabel}</button>
      )}
      {variant === 'dialog' && (
        <button type="button" className={`${secondaryButtonCls} max-md:flex-none max-md:px-5`} onClick={onCancel}>{cancelLabel ?? 'Cancelar'}</button>
      )}
      {failedMsg && okFiles.length > 0 && (
        <button type="button" className={secondaryButtonCls} onClick={() => finish(okFiles)}>Continuar com {okFiles.length}</button>
      )}
      <button
        ref={mainRef}
        type="button"
        className={`${buttonCls} max-md:flex-1`}
        disabled={busy || count === 0}
        aria-busy={busy || undefined}
        onClick={() => void run(failedMsg ? retryList : chosen, chosen)}
      >
        {mainLabel}
      </button>
      </div>
    </>
  )

  if (variant === 'bar') {
    return (
      <>
        <div className={count > 0 ? 'pb-32 md:pb-0' : undefined}>{body}</div>
        {count > 0 && (
          <div className="fixed inset-x-0 bottom-[calc(54px+env(safe-area-inset-bottom))] z-[9] border-t border-zinc-300 bg-white px-4 py-3 md:sticky md:inset-x-auto md:bottom-0 md:mt-4 md:rounded-xl md:border dark:border-zinc-700 dark:bg-zinc-900">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{bar}</div>
          </div>
        )}
      </>
    )
  }
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">{body}</div>
      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-300 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:flex-nowrap dark:border-zinc-700">{bar}</div>
    </>
  )
}

/** Janela "Escolher dos recentes" (orçamento: 1 item, cabeçalho do item, fileira de botões). */
export function SlicedPickerDialog({ onClose, onFiles }: { onClose: () => void; onFiles: (files: File[]) => void }) {
  const titleId = useId()
  const subtitleId = useId()
  const titleRef = useRef<HTMLHeadingElement>(null)
  return (
    <Modal labelledBy={titleId} describedBy={subtitleId} onClose={onClose} initialFocus={titleRef} className="md:w-[min(720px,calc(100vw-48px))]">
      <div className="flex items-start justify-between gap-3 border-b border-zinc-300 px-4 py-3 dark:border-zinc-700">
        <div className="min-w-0">
          <h2 ref={titleRef} tabIndex={-1} id={titleId} className={`${h2Cls} outline-none`}>Escolher dos recentes</h2>
          <p id={subtitleId} className="m-0 text-[13px] text-zinc-500">{PICKER_SUBTITLE}</p>
        </div>
        <button type="button" aria-label="Fechar" className={removeCls} onClick={onClose}>
          <CloseIcon size={16} stroke={2} />
        </button>
      </div>
      <SlicedPicker actionLabel={chooseLabel} cancelLabel="Cancelar" onCancel={onClose} onDone={onFiles} />
    </Modal>
  )
}
