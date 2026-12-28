import { useEffect, useId, useRef, useState } from 'react'
import { cancelJob, createMarketJob, watchJob } from '../agents/jobsClient'
import { formatBRL } from '../domain/money'
import type { Agent, Job, MarketPayload, MarketSource, MarketSourceResult } from '../domain/types'
import { amazonSearchUrl, hasOnlineAgent, mergeResult, OfflineError, positionVsMarket, referenceMedian, with3d, type MarketPosition } from '../market/marketClient'
import { openExternal } from '../platform/openExternal'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'

const SOURCE_NAMES: Record<MarketSource, string> = { mercadolivre: 'Mercado Livre', shopee: 'Shopee', amazon: 'Amazon' }
const SOURCE_CTA: Record<MarketSource, string> = { mercadolivre: 'Ver no Mercado Livre', shopee: 'Ver na Shopee', amazon: 'Ver na Amazon' }
const POSITION_LABELS: Record<MarketPosition, string> = {
  below: 'Seu preço está abaixo do mercado',
  within: 'Seu preço está na faixa do mercado',
  above: 'Seu preço está acima do mercado',
}
const SOURCE_ORDER: MarketSource[] = ['mercadolivre', 'shopee', 'amazon']
/** Sem resposta do agente em 2 min: a fonte vira falha (Amazon → link; Shopee continua bloqueada). */
const JOB_TIMEOUT_MS = 2 * 60 * 1000
const STATUS_TEXT = { blocked: 'Busca automática bloqueada.', empty: 'Nenhum anúncio encontrado.', error: 'Indisponível agora.' }

function SourceBlock({ result, pendingAgent }: { result: MarketSourceResult; pendingAgent?: string }) {
  if (pendingAgent) {
    return (
      <div className="space-y-1">
        <h3 className="font-medium">{SOURCE_NAMES[result.source]}</h3>
        <p role="status" className="text-sm text-zinc-500">Buscando no agente {pendingAgent}…</p>
      </div>
    )
  }
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{SOURCE_NAMES[result.source]}</h3>
      {result.summary ? (
        <p className="text-sm">
          {formatBRL(result.summary.minCents)} – {formatBRL(result.summary.maxCents)} · mediana {formatBRL(result.summary.medianCents)} ({result.summary.count} anúncios)
        </p>
      ) : (
        <p className="text-sm text-zinc-500">{STATUS_TEXT[result.status as keyof typeof STATUS_TEXT] ?? ''}</p>
      )}
      {result.status !== 'ok' && (
        <button type="button" className={secondaryButtonCls} onClick={() => void openExternal(result.fallbackUrl)}>
          {SOURCE_CTA[result.source]}
        </button>
      )}
      {result.listings.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm">Ver {result.listings.length} anúncios</summary>
          <ul className="mt-1 space-y-1">
            {result.listings.map((l, i) => (
              <li key={`${i}-${l.url}`}>
                <button type="button" className="text-left text-sm underline" onClick={() => void openExternal(l.url)}>
                  {formatBRL(l.priceCents)} — {l.title}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

const isTerminal = (job: Job) => job.status === 'done' || job.status === 'failed' || job.status === 'cancelled'

export function MarketPanel(props: {
  defaultKeywords: string
  priceCents: number
  online: boolean
  search: (keywords: string) => Promise<MarketSourceResult[]>
  onResults?: (keywords: string, results: MarketSourceResult[]) => void
  /** Agentes conhecidos: com market:amazon / market:shopee online, a busca também cria jobs. */
  agents?: Agent[]
  /** Resultado de um job do agente que chegou depois de onResults (substitui ou acrescenta a fonte). */
  onSourceResult?: (keywords: string, result: MarketSourceResult) => void
}) {
  const titleId = useId()
  const [keywords, setKeywords] = useState('')
  const [results, setResults] = useState<MarketSourceResult[] | null>(null)
  const [searched, setSearched] = useState<string | null>(null)
  const [pending, setPending] = useState<Partial<Record<MarketPayload['source'], string>>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const median = results ? referenceMedian(results) : null

  // Estado lido de callbacks assíncronos (jobs chegando depois do render que os criou).
  const run = useRef(0)
  const latest = useRef<MarketSourceResult[]>([])
  const saved = useRef(false)
  const stops = useRef(new Set<() => void>())
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  /** Jobs do agente ainda não terminais: cancelados numa nova busca ou ao desmontar. */
  const active = useRef(new Set<string>())
  const agentsRef = useRef<Agent[]>([])
  const onSourceRef = useRef(props.onSourceResult)
  useEffect(() => {
    agentsRef.current = props.agents ?? []
    onSourceRef.current = props.onSourceResult
  })

  function stopAll() {
    for (const stop of stops.current) stop()
    stops.current.clear()
    for (const t of timers.current) clearTimeout(t)
    timers.current.clear()
    for (const jobId of active.current) void cancelJob(jobId).catch(() => {})
    active.current.clear()
  }
  useEffect(() => () => {
    run.current = -1
    stopAll()
  }, [])

  function commit(next: MarketSourceResult[]) {
    latest.current = next
    setResults(next)
  }

  function agentJob(source: MarketPayload['source'], k: string, id: number) {
    const agent = agentsRef.current.find((a) => hasOnlineAgent([a], source))
    if (!agent) return
    setPending((p) => ({ ...p, [source]: agent.name }))
    const done = (result: MarketSourceResult | null) => {
      if (id !== run.current) return
      setPending((p) => {
        const { [source]: _gone, ...rest } = p
        return rest
      })
      if (!result) return
      commit(mergeResult(latest.current, result))
      if (saved.current) onSourceRef.current?.(k, result)
    }
    const failure: MarketSourceResult | null = source === 'amazon'
      ? { source, status: 'error', summary: null, listings: [], fallbackUrl: amazonSearchUrl(k) }
      : null
    let settled = false
    let jobId: string | null = null
    let stop = () => {}
    const settle = (result: MarketSourceResult | null, cancel: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      timers.current.delete(timer)
      stop()
      stops.current.delete(stop)
      if (jobId) {
        active.current.delete(jobId)
        if (cancel) void cancelJob(jobId).catch(() => {})
      }
      done(result)
    }
    const timer = setTimeout(() => settle(failure, true), JOB_TIMEOUT_MS)
    timers.current.add(timer)
    createMarketJob(source, k)
      .then((job) => {
        // Busca substituída (ou já encerrada por timeout) enquanto o job era criado: não deixa ele rodando.
        if (settled || id !== run.current) {
          void cancelJob(job.id).catch(() => {})
          return
        }
        jobId = job.id
        active.current.add(job.id)
        stop = watchJob(job.id, (j) => {
          if (!isTerminal(j)) return
          settle(j.status === 'done' && j.result ? (j.result as MarketSourceResult) : failure, false)
        })
        if (settled) stop()
        else stops.current.add(stop)
      })
      .catch(() => settle(failure, false))
  }

  async function compare() {
    const k = with3d(keywords || props.defaultKeywords)
    if (!k) {
      setError('Escreva o que pesquisar (ou preencha a descrição).')
      return
    }
    stopAll()
    const id = ++run.current
    saved.current = false
    latest.current = []
    setResults(null)
    setPending({})
    setSearched(k)
    setBusy(true)
    setError(null)
    // Em paralelo à edge function: a Amazon só existe pelo agente.
    agentJob('amazon', k, id)
    try {
      const edge = await props.search(k)
      if (id !== run.current) return
      commit([...edge, ...latest.current.filter((x) => !edge.some((y) => y.source === x.source))])
      props.onResults?.(k, latest.current)
      saved.current = true
      if (edge.some((r) => r.source === 'shopee' && r.status === 'blocked')) agentJob('shopee', k, id)
    } catch (e) {
      if (id !== run.current) return
      setError(e instanceof OfflineError ? 'Sem internet.' : 'Não foi possível pesquisar agora.')
    } finally {
      if (id === run.current) setBusy(false)
    }
  }

  const blocks = SOURCE_ORDER.flatMap((source) => {
    const result = results?.find((r) => r.source === source)
    if (result) return [<SourceBlock key={source} result={result} pendingAgent={pending[source as MarketPayload['source']]} />]
    if (searched === null) return []
    if (source === 'amazon') {
      const agent = pending.amazon
      const stub: MarketSourceResult = { source, status: 'empty', summary: null, listings: [], fallbackUrl: amazonSearchUrl(searched) }
      if (!agent && !results) return []
      return [agent
        ? <SourceBlock key={source} result={stub} pendingAgent={agent} />
        : (
          <div key={source} className="space-y-1">
            <h3 className="font-medium">{SOURCE_NAMES[source]}</h3>
            <p className="text-sm text-zinc-500">Sem agente online para buscar na Amazon.</p>
            <button type="button" className={secondaryButtonCls} onClick={() => void openExternal(stub.fallbackUrl)}>{SOURCE_CTA[source]}</button>
          </div>
        )]
    }
    return []
  })

  return (
    <section aria-labelledby={titleId} className="space-y-3 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
      <div>
        <h2 id={titleId} className="text-base [font-stretch:108%] [font-weight:650]">Comparar com preços de mercado</h2>
        <p className="text-[13px] text-zinc-500">Veja quanto peças parecidas custam no Mercado Livre, na Shopee e na Amazon.</p>
      </div>
      <div className="flex gap-2">
        <input
          aria-label="Palavras-chave"
          className={inputCls}
          placeholder={props.defaultKeywords || 'ex.: suporte de headset'}
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
        />
        <button type="button" className={buttonCls} disabled={!props.online || busy} onClick={() => void compare()}>
          Comparar
        </button>
      </div>
      {!props.online && <p className="text-xs text-zinc-500">Comparação precisa de internet.</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {median !== null && (
        <p data-testid="market-position" className="text-sm font-medium">
          {POSITION_LABELS[positionVsMarket(props.priceCents, median)]} (mediana {formatBRL(median)})
        </p>
      )}
      {blocks}
    </section>
  )
}
