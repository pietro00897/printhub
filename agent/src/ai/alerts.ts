import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { AlertStatus, Cloud } from '../cloud'
import type { Logger } from '../log'
import type { AiSettings } from './aiSettings'
import type { Ntfy } from './ntfy'
import { BUCKET_MAX_BYTES, createShrink } from '../printers/snapshots'

export const NTFY_IMAGE_MAX_BYTES = 300 * 1024

export interface AlertsDeps {
  cloud: Pick<Cloud, 'uploadAlertSnapshot' | 'insertAlert' | 'getAlertStatus' | 'updateAlert' | 'listOpenAlerts'>
  ntfy: Pick<Ntfy, 'notify'>
  settings: Pick<AiSettings, 'ntfy'>
  /** `<supabaseUrl>/functions/v1/ai-action` */
  actionUrl: string
  log: Pick<Logger, 'info' | 'warn'>
  shrink?: (jpeg: Buffer, maxBytes: number) => Promise<Buffer | null>
  newId?: () => string
  newToken?: () => string
}

export interface OpenAlertInput {
  printerId: string
  printerName: string
  fileName: string | null
  score: number
  jpeg: Buffer
  autoPauseMin: number
  /** false quando a impressora não pausa (driver sem a capability `pause`): o ntfy não oferece "Pausar agora". Padrão: true. */
  canPause?: boolean
}

export interface Alerts {
  /**
   * Cria o alerta na nuvem e dispara o ntfy SEM esperar por ele (o ciclo da IA não pode parar numa notificação lenta).
   * Nunca lança por falha de rede: sem nuvem o alerta vale só localmente (e o ntfy vai sem botões).
   */
  open(input: OpenAlertInput): Promise<{ id: string }>
  /** Status na nuvem, ou null se não deu para ler; null nunca autoriza pausa automática. */
  status(id: string): Promise<AlertStatus | null>
  /** Muda o status só se ainda estiver em `from`. */
  mark(id: string, status: AlertStatus, by: 'agent', from: AlertStatus[]): Promise<void>
  /** Dispara o aviso de pausa sem esperar. */
  notifyAutoPaused(printerName: string): void
  /** Alertas `open` desta impressora na nuvem, ou null se não deu para ler. */
  listOpen(printerId: string): Promise<Array<{ id: string; createdAt: number }> | null>
  /** Espera as notificações em andamento (testes e encerramento). */
  flush(): Promise<void>
}

export const NO_CLOUD_NOTE = '(sem conexão com a nuvem: responda pelo app quando voltar)'

export const sha256hex = (s: string): string => createHash('sha256').update(s).digest('hex')
const fmt = (n: number): string => n.toFixed(2).replace('.', ',')
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function createAlerts(deps: AlertsDeps): Alerts {
  const { cloud, log } = deps
  const shrink = deps.shrink ?? createShrink()
  const newId = deps.newId ?? randomUUID
  const newToken = deps.newToken ?? (() => randomBytes(32).toString('base64url'))

  const pending = new Set<Promise<void>>()
  /** Envia em segundo plano; falha só vira log (o ntfy já registra a sua, sem dados sensíveis). */
  function detach(what: string, send: () => Promise<void>): void {
    const p: Promise<void> = send()
      .catch((e: unknown) => log.warn(`${what}: o ntfy falhou (${msg(e)}).`))
      .finally(() => pending.delete(p))
    pending.add(p)
  }

  return {
    async open(i) {
      const id = newId()
      const token = newToken()
      const small = await shrink(i.jpeg, NTFY_IMAGE_MAX_BYTES).catch(() => null)
      const stored = small ?? (i.jpeg.length <= BUCKET_MAX_BYTES ? i.jpeg : null)

      let path: string | null = null
      if (stored) {
        try {
          path = await cloud.uploadAlertSnapshot(i.printerId, id, stored)
        } catch (e) {
          log.warn(`Alerta ${i.printerId}: foto não enviada (${msg(e)})`)
        }
      }
      let registered = true
      try {
        await cloud.insertAlert({
          id, printer_id: i.printerId, score: i.score, snapshot_path: path, file_name: i.fileName, action_token_hash: sha256hex(token),
        })
      } catch (e) {
        registered = false
        log.warn(`Alerta ${i.printerId}: não consegui registrar na nuvem (${msg(e)}). Segue só localmente.`)
      }
      log.info(`Possível falha em ${i.printerName} (score ${fmt(i.score)}).`)

      const ntfy = deps.settings.ntfy()
      if (!ntfy) {
        log.info('ntfy não configurado: sem notificação no celular.')
        return { id }
      }
      const parts = [`Score ${fmt(i.score)}`]
      if (i.fileName) parts.push(i.fileName)
      if (i.autoPauseMin > 0) parts.push(`pausarei em ${i.autoPauseMin} min se você não responder`)
      // sem registro na nuvem os botões não teriam alerta para agir: o app é o único caminho quando a rede voltar
      if (!registered) parts.push(NO_CLOUD_NOTE)
      const action = (label: string, kind: 'pause' | 'ignore') => ({
        label,
        url: deps.actionUrl,
        body: JSON.stringify({ alertId: id, token, action: kind }),
      })
      detach(`Alerta ${i.printerId}`, () =>
        deps.ntfy.notify({
          server: ntfy.server,
          topic: ntfy.topic,
          title: `Possível falha na ${i.printerName}`,
          message: parts.join(' · '),
          priority: 'urgent',
          image: small ?? undefined,
          actions: registered ? [...(i.canPause === false ? [] : [action('Pausar agora', 'pause')]), action('Está tudo bem', 'ignore')] : undefined,
        }),
      )
      return { id }
    },

    async status(id) {
      try {
        return await cloud.getAlertStatus(id)
      } catch {
        return null
      }
    },

    async mark(id, status, by, from) {
      try {
        await cloud.updateAlert(id, { status, resolved_by: by }, from)
      } catch (e) {
        log.warn(`Não consegui atualizar o alerta (${status}): ${msg(e)}`)
      }
    },

    notifyAutoPaused(printerName) {
      const ntfy = deps.settings.ntfy()
      if (!ntfy) return
      detach(`Aviso de pausa de ${printerName}`, () =>
        deps.ntfy.notify({
          server: ntfy.server,
          topic: ntfy.topic,
          title: `Pausei a ${printerName}`,
          message: 'Não houve resposta ao alerta e a falha continuava. A impressão está pausada.',
          priority: 'high',
        }),
      )
    },

    async listOpen(printerId) {
      try {
        const rows = await cloud.listOpenAlerts(printerId)
        return rows.map((r) => ({ id: r.id, createdAt: new Date(r.created_at).getTime() }))
      } catch (e) {
        log.warn(`Não consegui listar os alertas abertos de ${printerId}: ${msg(e)}`)
        return null
      }
    },

    async flush() {
      await Promise.allSettled(pending)
    },
  }
}
