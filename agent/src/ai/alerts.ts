import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { AlertStatus, Cloud } from '../cloud'
import type { Logger } from '../log'
import type { AiSettings } from './aiSettings'
import type { Ntfy } from './ntfy'
import { BUCKET_MAX_BYTES, createShrink } from '../printers/snapshots'

export const NTFY_IMAGE_MAX_BYTES = 300 * 1024

export interface AlertsDeps {
  cloud: Pick<Cloud, 'uploadAlertSnapshot' | 'insertAlert' | 'getAlertStatus' | 'updateAlert'>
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
}

export interface Alerts {
  /** Cria o alerta (nuvem + ntfy). Nunca lança: sem rede o alerta vale só localmente. */
  open(input: OpenAlertInput): Promise<{ id: string }>
  /** Status na nuvem, ou null se não deu para ler (sem rede: vale o estado local). */
  status(id: string): Promise<AlertStatus | null>
  /** Muda o status só se ainda estiver em `from`. */
  mark(id: string, status: AlertStatus, by: 'agent', from: AlertStatus[]): Promise<void>
  notifyAutoPaused(printerName: string): Promise<void>
}

export const sha256hex = (s: string): string => createHash('sha256').update(s).digest('hex')
const fmt = (n: number): string => n.toFixed(2).replace('.', ',')
const msg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export function createAlerts(deps: AlertsDeps): Alerts {
  const { cloud, log } = deps
  const shrink = deps.shrink ?? createShrink()
  const newId = deps.newId ?? randomUUID
  const newToken = deps.newToken ?? (() => randomBytes(32).toString('base64url'))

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
      try {
        await cloud.insertAlert({ id, printer_id: i.printerId, score: i.score, snapshot_path: path, action_token_hash: sha256hex(token) })
      } catch (e) {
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
      const action = (label: string, kind: 'pause' | 'ignore') => ({
        label,
        url: deps.actionUrl,
        body: JSON.stringify({ alertId: id, token, action: kind }),
      })
      try {
        await deps.ntfy.notify({
          server: ntfy.server,
          topic: ntfy.topic,
          title: `Possível falha na ${i.printerName}`,
          message: parts.join(' · '),
          priority: 'urgent',
          image: small ?? undefined,
          actions: [action('Pausar agora', 'pause'), action('Está tudo bem', 'ignore')],
        })
      } catch {
        // o ntfy já registrou a falha (sem dados sensíveis); a pausa automática segue valendo
      }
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

    async notifyAutoPaused(printerName) {
      const ntfy = deps.settings.ntfy()
      if (!ntfy) return
      try {
        await deps.ntfy.notify({
          server: ntfy.server,
          topic: ntfy.topic,
          title: `Pausei a ${printerName}`,
          message: 'Não houve resposta ao alerta e a falha continuava. A impressão está pausada.',
          priority: 'high',
        })
      } catch {
        // idem
      }
    },
  }
}
