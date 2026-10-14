import { useState } from 'react'
import { formatBRL } from '../domain/money'
import type { MarketSource, MarketSourceResult } from '../domain/types'
import { OfflineError, positionVsMarket, referenceMedian, type MarketPosition } from '../market/marketClient'
import { openExternal } from '../platform/openExternal'
import { buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'

const SOURCE_NAMES: Record<MarketSource, string> = { mercadolivre: 'Mercado Livre', shopee: 'Shopee', amazon: 'Amazon' }
const SOURCE_CTA: Record<MarketSource, string> = { mercadolivre: 'Ver no Mercado Livre', shopee: 'Ver na Shopee', amazon: 'Ver na Amazon' }
const POSITION_LABELS: Record<MarketPosition, string> = {
  below: 'Seu preço está abaixo do mercado',
  within: 'Seu preço está na faixa do mercado',
  above: 'Seu preço está acima do mercado',
}
const STATUS_TEXT = { blocked: 'Busca automática bloqueada.', empty: 'Nenhum anúncio encontrado.', error: 'Indisponível agora.' }

function SourceBlock({ result }: { result: MarketSourceResult }) {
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

export function MarketPanel(props: {
  defaultKeywords: string
  priceCents: number
  online: boolean
  search: (keywords: string) => Promise<MarketSourceResult[]>
  onResults?: (keywords: string, results: MarketSourceResult[]) => void
}) {
  const [keywords, setKeywords] = useState('')
  const [results, setResults] = useState<MarketSourceResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const median = results ? referenceMedian(results) : null

  async function compare() {
    const k = (keywords || props.defaultKeywords).trim()
    if (!k) {
      setError('Escreva o que pesquisar (ou preencha a descrição).')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await props.search(k)
      setResults(r)
      props.onResults?.(k, r)
    } catch (e) {
      setError(e instanceof OfflineError ? 'Sem internet.' : 'Não foi possível pesquisar agora.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Mercado" className="space-y-3 rounded-xl bg-white p-4 shadow-sm dark:bg-zinc-900">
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
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {median !== null && (
        <p data-testid="market-position" className="text-sm font-medium">
          {POSITION_LABELS[positionVsMarket(props.priceCents, median)]} (mediana {formatBRL(median)})
        </p>
      )}
      {results?.map((r) => <SourceBlock key={r.source} result={r} />)}
    </section>
  )
}
