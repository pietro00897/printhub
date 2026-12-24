import { useState } from 'react'
import { useJob } from '../agents/useJob'
import { friendlyError } from '../cloud/friendlyError'
import type { PrinterCapability, PrinterCommand, PrinterStatus } from '../domain/types'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { effectiveState } from './effectiveState'
import { sendCommand } from './printersClient'
import { useNow } from './useNow'
import { SectionTitle } from '../ui/layout'

export const MAX_NOZZLE = 300
export const MAX_BED = 120
export const CONFIRM_NOZZLE = 260
export const CONFIRM_BED = 100
const STEPS = [0.1, 1, 10]
const AXES = ['x', 'y', 'z'] as const

interface Pending {
  command: PrinterCommand
  label: string
  message: string
}

function JobState({ jobId, label }: { jobId: string; label: string }) {
  const job = useJob(jobId)
  if (!job || job.status === 'queued' || job.status === 'running') {
    return <p role="status" className="text-sm text-zinc-500">{label}: enviando…</p>
  }
  if (job.status === 'done') return <p role="status" className="text-sm text-green-800 dark:text-green-300">{label}: feito</p>
  // o motivo vem do agente; se chegar em inglês, vira uma frase genérica em português
  const why = job.error ? friendlyError(job.error, { fallback: 'a impressora recusou o comando' }) : job.status === 'cancelled' ? 'cancelado' : ''
  return (
    <p role="alert" className="text-sm text-danger">
      {label}: falhou{why ? ` (${why})` : ''}
    </p>
  )
}

export function PrinterControls({ printerId, status, capabilities, now }: { printerId: string; status: PrinterStatus | undefined; capabilities: PrinterCapability[]; now?: number }) {
  const has = (c: PrinterCapability) => capabilities.includes(c)
  const ticking = useNow()
  const state = effectiveState(status, now ?? ticking)
  const [pending, setPending] = useState<Pending | null>(null)
  const [last, setLast] = useState<{ jobId: string; label: string } | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [temps, setTemps] = useState<{ nozzle: string; bed: string }>({ nozzle: '', bed: '' })
  const [tempError, setTempError] = useState<string | null>(null)

  const run = async (command: PrinterCommand, label: string) => {
    setBusy(true)
    setSendError(null)
    try {
      const jobId = await sendCommand(printerId, command)
      setLast({ jobId, label })
    } catch (e) {
      setLast(null)
      setSendError(friendlyError(e, { fallback: 'Não consegui enviar o comando. Tente de novo.' }))
    } finally {
      setBusy(false)
    }
  }

  const ask = (command: PrinterCommand, label: string, message: string | null) => {
    if (message) setPending({ command, label, message })
    else void run(command, label)
  }

  const applyTemp = (target: 'nozzle' | 'bed') => {
    const raw = temps[target].trim().replace(',', '.')
    const value = Number(raw)
    const max = target === 'nozzle' ? MAX_NOZZLE : MAX_BED
    const name = target === 'nozzle' ? 'Bico' : 'Mesa'
    if (raw === '' || !Number.isFinite(value) || value < 0 || value > max) {
      setTempError(`${name}: use um valor de 0 a ${max} °C.`)
      return
    }
    setTempError(null)
    const high = value > (target === 'nozzle' ? CONFIRM_NOZZLE : CONFIRM_BED)
    ask({ action: 'temp', target, value }, `${name} ${value} °C`, high ? `${name} a ${value} °C é uma temperatura alta. Aplicar mesmo assim?` : null)
  }

  const motionLocked = state === 'printing' || state === 'paused' || state === 'offline'
  const active = state === 'printing' || state === 'paused'
  const fileLabel = status?.fileName ?? 'a impressão'
  // o agente compara com o arquivo que está imprimindo e recusa se a impressão trocou
  const target = status?.fileName ? { fileName: status.fileName } : {}

  return (
    <section aria-label="Controles" className="space-y-3">
      <SectionTitle>Controles</SectionTitle>

      {has('pause') && (
        <div className="flex flex-wrap gap-2">
          {state === 'paused' ? (
            <button type="button" className={secondaryButtonCls} disabled={busy} onClick={() => ask({ action: 'resume', ...target }, 'Retomar', null)}>Retomar</button>
          ) : (
            <button type="button" className={secondaryButtonCls} disabled={busy || state !== 'printing'} onClick={() => ask({ action: 'pause', ...target }, 'Pausar', null)}>Pausar</button>
          )}
          <button
            type="button"
            className={secondaryButtonCls}
            disabled={busy || !active}
            onClick={() => ask({ action: 'cancel', ...target }, 'Cancelar', `Cancelar a impressão de ${fileLabel}?`)}
          >
            Cancelar
          </button>
        </div>
      )}

      {has('temp') && (
        <div className="space-y-2">
          {(['nozzle', 'bed'] as const).map((t) => {
            const name = t === 'nozzle' ? 'Bico' : 'Mesa'
            return (
              <div key={t} className="flex items-end gap-2">
                <label className="min-w-0 flex-1 space-y-1">
                  <span className="text-sm text-zinc-500">{name} (°C)</span>
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    aria-label={t === 'nozzle' ? 'Temperatura do bico' : 'Temperatura da mesa'}
                    value={temps[t]}
                    onChange={(e) => setTemps({ ...temps, [t]: e.target.value })}
                  />
                </label>
                <button type="button" className={buttonCls} disabled={busy} aria-label={`Aplicar ${name.toLowerCase()}`} onClick={() => applyTemp(t)}>Aplicar</button>
              </div>
            )
          })}
          {tempError && <p role="alert" className="text-sm text-danger">{tempError}</p>}
        </div>
      )}

      {has('light') && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            role="switch"
            checked={status?.light === true}
            disabled={busy}
            onChange={(e) => ask({ action: 'light', on: e.target.checked }, e.target.checked ? 'Ligar luz' : 'Desligar luz', null)}
          />
          <span>Luz</span>
        </label>
      )}

      {(has('jog') || has('home')) && (
        <details className="border-t border-zinc-300 pt-3 dark:border-zinc-700">
          <summary className="cursor-pointer font-medium">Mover eixos</summary>
          <div className="mt-3 space-y-3">
            <p className="text-sm text-amber-900 dark:text-amber-200">Confira que a mesa está livre.</p>
            {motionLocked && (
              <p className="text-sm text-zinc-500">
                {state === 'offline' ? 'Impressora sem resposta.' : 'Indisponível durante a impressão.'}
              </p>
            )}
            {has('home') && (
              <div className="flex flex-wrap gap-2">
                {has('homeAxes') ? (
                  <>
                    {AXES.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={secondaryButtonCls}
                        disabled={busy || motionLocked}
                        onClick={() => ask({ action: 'home', axes: [a] }, `Home ${a.toUpperCase()}`, `Levar o eixo ${a.toUpperCase()} à origem? Confira que a mesa está livre.`)}
                      >
                        Home {a.toUpperCase()}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={secondaryButtonCls}
                      disabled={busy || motionLocked}
                      onClick={() => ask({ action: 'home', axes: [] }, 'Home todos', 'Levar todos os eixos à origem? Confira que a mesa está livre.')}
                    >
                      Home todos
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={secondaryButtonCls}
                    disabled={busy || motionLocked}
                    onClick={() => ask({ action: 'home', axes: [] }, 'Home', 'Levar todos os eixos à origem? Confira que a mesa está livre.')}
                  >
                    Home
                  </button>
                )}
              </div>
            )}
            {has('jog') &&
              AXES.map((a) => (
                <div key={a} className="flex flex-wrap items-center gap-1">
                  <span className="w-6 font-medium">{a.toUpperCase()}</span>
                  {[...STEPS].reverse().map((s) => (
                    <button key={`-${s}`} type="button" className={secondaryButtonCls} disabled={busy || motionLocked} aria-label={`${a.toUpperCase()} menos ${s} mm`} onClick={() => ask({ action: 'jog', axis: a, mm: -s }, `${a.toUpperCase()} -${s} mm`, null)}>
                      −{s}
                    </button>
                  ))}
                  {STEPS.map((s) => (
                    <button key={`+${s}`} type="button" className={secondaryButtonCls} disabled={busy || motionLocked} aria-label={`${a.toUpperCase()} mais ${s} mm`} onClick={() => ask({ action: 'jog', axis: a, mm: s }, `${a.toUpperCase()} +${s} mm`, null)}>
                      +{s}
                    </button>
                  ))}
                </div>
              ))}
          </div>
        </details>
      )}

      {pending && (
        <div role="alertdialog" aria-label="Confirmar comando" className="space-y-2 rounded-xl border border-orange-600 bg-white p-4 dark:border-orange-300 dark:bg-zinc-900">
          <p>{pending.message}</p>
          <div className="flex gap-2">
            <button
              type="button"
              className={buttonCls}
              onClick={() => {
                const p = pending
                setPending(null)
                void run(p.command, p.label)
              }}
            >
              Confirmar
            </button>
            <button type="button" className={secondaryButtonCls} onClick={() => setPending(null)}>Voltar</button>
          </div>
        </div>
      )}

      {sendError && <p role="alert" className="text-sm text-danger">{sendError}</p>}
      {last && <JobState key={last.jobId} jobId={last.jobId} label={last.label} />}
    </section>
  )
}
