import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { unitPriceText } from './unitText'
import { formatBRL, parseBRL } from '../domain/money'
import type { CalcBreakdown } from '../domain/types'
import { canAnimate, EASE_OUT, EASE_PRINT, prefersReducedMotion } from './motion'
import { priceLayers, type LayerKey, type PriceLayer } from './priceLayers'
import { centsPerGram, type RoundMode } from '../calc/pricing'

const numFmt = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmt = (cents: number) => numFmt.format(Math.round(cents) / 100)

const LAYER_COLORS: Record<Exclude<LayerKey, 'filament'>, string> = {
  energy: 'var(--color-layer-energy)',
  wear: 'var(--color-layer-wear)',
  labor: 'var(--color-layer-labor)',
  failures: 'var(--color-layer-wear)',
  extras: 'var(--color-layer-extras)',
  fees: 'var(--color-layer-fees)',
  profit: 'var(--color-orange-300)',
}
const LOSS_COLOR = 'var(--color-graphite-loss)'
const MIN_SHARE = 0.035
const INK = 'text-graphite-ink'
const MUTED = 'text-graphite-muted'
const ROUND_BTN =
  'min-h-11 min-w-11 rounded-lg border border-graphite-field px-3 font-semibold tabular-nums transition-colors duration-150 hover:border-graphite-muted hover:bg-white/5 focus-visible:outline-orange-300 md:min-h-9'
const PLATE_SURFACE =
  'border border-plate-edge bg-plate text-graphite-ink shadow-plate'

function layerColor(l: PriceLayer, filamentColor: string): string {
  if (l.kind === 'profit' && l.cents < 0) return LOSS_COLOR
  return l.key === 'filament' ? filamentColor : LAYER_COLORS[l.key]
}

/** O preço sobe até o novo valor em 320 ms (ease-out quart); com movimento reduzido, troca direto. */
function useTweenedPrice(cents: number, bigRef: RefObject<HTMLElement | null>, barRef: RefObject<HTMLElement | null>) {
  const shown = useRef(cents)
  const raf = useRef(0)
  const first = useRef(true)
  useLayoutEffect(() => {
    const write = (v: number) => {
      shown.current = v
      const text = fmt(v)
      if (bigRef.current) bigRef.current.textContent = text
      if (barRef.current) barRef.current.textContent = `R$ ${text}`
    }
    const canTween = typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function'
    if (canTween) cancelAnimationFrame(raf.current)
    if (first.current || !canTween || shown.current === cents || prefersReducedMotion()) {
      first.current = false
      write(cents)
      return
    }
    const from = shown.current
    const t0 = performance.now()
    const step = (t: number) => {
      // o timestamp do quadro pode vir antes de t0: sem o piso em 0 o número passava por valores negativos
      const k = Math.min(1, Math.max(0, (t - t0) / 320))
      write(Math.round(from + (cents - from) * (1 - Math.pow(1 - k, 4))))
      if (k < 1) raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf.current)
  }, [cents, bigRef, barRef])
}

/** Imprime as camadas de baixo para cima: a barra é revelada da esquerda para a direita e o "bico" percorre a borda. */
function printRows(rows: HTMLElement[], baseDelay: number) {
  if (!canAnimate()) return
  const reduce = prefersReducedMotion()
  rows.forEach((li, i) => {
    if (reduce) {
      li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: i * 40, fill: 'backwards' })
      return
    }
    const bar = li.querySelector<HTMLElement>('[data-bar]')
    const nozzle = li.querySelector<HTMLElement>('[data-nozzle]')
    const meta = li.querySelector<HTMLElement>('[data-meta]')
    const track = bar?.parentElement
    if (!bar || !nozzle || !meta || !track) return
    const pass = 230
    const delay = baseDelay + i * 70
    const width = bar.getBoundingClientRect().width
    const start = (track.getBoundingClientRect().width - width) / 2
    bar.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: pass, delay, easing: EASE_PRINT, fill: 'backwards' })
    nozzle.animate(
      [
        { transform: `translateX(${start}px)`, opacity: 1 },
        { transform: `translateX(${start + width}px)`, opacity: 1, offset: 0.92 },
        { transform: `translateX(${start + width}px)`, opacity: 0 },
      ],
      { duration: pass + 60, delay, easing: EASE_PRINT },
    )
    meta.animate([{ opacity: 0, transform: 'translateX(-4px)' }, { opacity: 1, transform: 'none' }], {
      duration: 260,
      delay: delay + pass * 0.55,
      easing: EASE_OUT,
      fill: 'backwards',
    })
  })
}

const centsToText = (c: number) => (c / 100).toFixed(2).replace('.', ',')

function PlateMoneyField({ cents, onChange, pending = false }: { cents: number; onChange: (cents: number) => void; pending?: boolean }) {
  const [text, setText] = useState(centsToText(cents))
  const [seen, setSeen] = useState(cents)
  const [focused, setFocused] = useState(false)
  // Não reescreve o campo enquanto a pessoa digita (ex.: "100," no meio), só quando ela sai dele.
  if (seen !== cents && !focused) {
    setSeen(cents)
    if (parseBRL(text) !== cents) setText(centsToText(cents))
  }
  return (
    <label className="mt-5 grid gap-1.5">
      <span className={`text-[13px] font-medium ${MUTED}`}>Preço final</span>
      <input
        className={`min-h-[42px] w-full rounded-lg border border-graphite-field bg-white/5 px-3 py-2 text-xl font-semibold tabular-nums transition-[border-color,box-shadow] duration-150 outline-none [font-stretch:80%] hover:border-graphite-muted focus:border-orange-300 focus:ring-[3px] focus:ring-orange-300/30 ${INK}`}
        inputMode="decimal"
        // Orçamento vazio: sem tempo nem gramas não há preço pra mostrar
        value={pending && !focused ? '' : text}
        placeholder={pending ? 'Opcional' : undefined}
        onChange={(e) => {
          setText(e.target.value)
          const next = parseBRL(e.target.value)
          // preço final negativo não existe: só aceita de 0 para cima
          if (next !== null && next >= 0) onChange(next)
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          const next = parseBRL(text)
          if (next !== null && next >= 0 && next !== cents) onChange(next)
          // força a releitura do valor guardado no próximo render
          setSeen(Number.NaN)
        }}
      />
    </label>
  )
}

export function PricePlate(props: {
  breakdown: CalcBreakdown
  frozen: boolean
  overridden: boolean
  quantity: number
  /** Itens do orçamento; a lista só aparece com 2 ou mais. */
  items: { name: string; quantity: number; subtotalCents: number }[]
  extrasCents: number
  filamentColor?: string
  onFinalPrice: (cents: number) => void
  onResetFinal: () => void
  actions?: ReactNode
  /** Nada de produção preenchido (sem tempo e sem gramas): o valor ainda não quer dizer nada. */
  pending?: boolean
  /** Mão de obra zerada em todos os itens: aviso discreto com atalho para o campo. */
  onAddLabor?: () => void
  /** Botões "Inteiro" e ",90": arredondam para cima o preço por unidade. Ausente = sem os botões. */
  onRound?: (mode: RoundMode) => void
  /** Gramas do pedido todo, para o "R$ por grama". */
  totalGrams?: number
}) {
  const b = props.breakdown
  const layers = priceLayers(b, { quantity: props.quantity, extrasCents: props.extrasCents })
  const filamentColor = props.filamentColor && /^#[0-9a-f]{3,8}$/i.test(props.filamentColor) ? props.filamentColor : 'var(--color-rail-ink)'
  const max = Math.max(...layers.map((l) => Math.abs(l.cents)), 1)
  const loss = b.profitCents < 0

  const plateRef = useRef<HTMLElement>(null)
  const stackRef = useRef<HTMLOListElement>(null)
  const priceRef = useRef<HTMLSpanElement>(null)
  const barPriceRef = useRef<HTMLSpanElement>(null)
  useTweenedPrice(b.finalPriceCents, priceRef, barPriceRef)

  // Ao montar imprime tudo; depois só as camadas que acabaram de aparecer (editar valores não reimprime).
  const keysText = layers.map((l) => l.key).join()
  const prevKeys = useRef<string[] | null>(null)
  useLayoutEffect(() => {
    const stack = stackRef.current
    if (!stack) return
    const keys = keysText.split(',')
    const prev = prevKeys.current
    prevKeys.current = keys
    const rows = [...stack.children] as HTMLElement[]
    if (prev === null) printRows(rows, 120)
    else printRows(rows.filter((_, i) => !prev.includes(keys[i])), 0)
  }, [keysText])

  // A barra fixa do celular some enquanto a placa completa está visível.
  const [plateVisible, setPlateVisible] = useState(false)
  useEffect(() => {
    const el = plateRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setPlateVisible(entry.isIntersecting), { threshold: 0.25 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const differs = b.finalPriceCents !== b.suggestedPriceCents
  const positive = layers.filter((l) => l.cents > 0)
  const multi = props.items.length > 1
  const pending = !!props.pending
  const singleQty = multi ? 1 : (props.items[0]?.quantity ?? 1)
  const discounted = !!b.discountCents && b.listPriceCents != null
  const perGram = centsPerGram(b.finalPriceCents, props.totalGrams ?? 0)

  return (
    <>
      <section
        ref={plateRef}
        aria-label="Preço do orçamento"
        className={`scroll-mt-4 rounded-2xl p-[22px] pb-5 min-[1100px]:sticky min-[1100px]:top-6 ${PLATE_SURFACE}`}
      >
        {pending && (
          <div data-testid="price-pending">
            <p className="text-[26px] leading-[1.1] [font-stretch:80%] [font-weight:680]">Preencha tempo e gramas</p>
            <p className={`mt-2 text-sm ${MUTED}`}>Suba o arquivo fatiado ou digite o tempo de impressão e os gramas para ver o preço.</p>
          </div>
        )}
        <p aria-hidden="true" hidden={pending} className="flex items-baseline gap-1 text-[58px] leading-none tabular-nums [font-stretch:68%] [font-weight:720]">
          <small className={`text-[26px] [font-weight:600] ${MUTED}`}>R$</small>
          <span ref={priceRef} />
        </p>
        <p className="sr-only" aria-live="polite">{pending ? 'Preço: preencha tempo e gramas' : `Preço ${formatBRL(b.finalPriceCents)}`}</p>
        {!pending && discounted && (
          <p className={`mt-1.5 text-sm ${MUTED}`} data-testid="price-discount">
            <s className="num" aria-label={`Sem desconto: ${formatBRL(b.listPriceCents!)}`}>{formatBRL(b.listPriceCents!)}</s>
            {' '}· desconto de <b className={`num font-[650] ${INK}`}>{formatBRL(b.discountCents!)}</b>
          </p>
        )}
        {!pending && singleQty > 1 && (
          <p className={`mt-1.5 text-sm ${MUTED}`} data-testid="price-each">
            <b className={`num font-[650] ${INK}`}>{unitPriceText(b.finalPriceCents, singleQty)}</b> cada · {singleQty} unidades
          </p>
        )}
        <p hidden={pending} className={`mt-2 text-sm ${MUTED}`}>
          {loss ? (
            <>Prejuízo de <b className="num font-[650] text-graphite-loss">R$ {fmt(-b.profitCents)}</b> com esse preço</>
          ) : (
            <>Lucro de <b className="num font-[650] text-orange-300">R$ {fmt(b.profitCents)}</b>, {Math.round(b.effectiveMarginPct)}% sobre o custo</>
          )}
        </p>

        <div hidden={pending}>
        <ol ref={stackRef} aria-label="Como o preço se forma, da base para o topo" className="mt-[22px] flex list-none flex-col-reverse p-0">
          {layers.map((l) => {
            const isLoss = l.kind === 'profit' && l.cents < 0
            const share = isLoss ? MIN_SHARE : Math.max(Math.abs(l.cents) / max, MIN_SHARE)
            const metaColor = l.kind === 'profit' ? (isLoss ? 'text-graphite-loss' : 'text-orange-300') : null
            return (
              <li key={l.key} className="grid h-[26px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
                <div className="relative h-full">
                  <div
                    data-bar=""
                    className="absolute inset-x-0 inset-y-px origin-center rounded-[2px] transition-[transform,background-color] duration-[280ms] ease-[cubic-bezier(.16,1,.3,1)]"
                    style={{
                      transform: `scaleX(${share.toFixed(4)})`,
                      backgroundColor: layerColor(l, filamentColor),
                      boxShadow: l.key === 'filament' ? 'inset 0 0 0 1px rgb(255 255 255 / .32)' : undefined,
                      backgroundImage: l.key === 'failures' ? 'repeating-linear-gradient(135deg, rgb(255 255 255 / .22) 0 3px, transparent 3px 7px)' : undefined,
                    }}
                  />
                  <span data-nozzle="" aria-hidden="true" className="absolute -top-[3px] -bottom-[3px] left-0 w-[3px] rounded-[2px] bg-nozzle opacity-0" />
                </div>
                <div data-meta="" className="flex min-w-[154px] justify-between gap-2.5 text-[13.5px]">
                  <span className={metaColor ?? MUTED}>{l.label}</span>
                  <span className={`tabular-nums [font-stretch:80%] ${metaColor ? `${metaColor} font-[650]` : `${INK} font-[550]`}`}>
                    {l.cents < 0 ? '−' : ''}
                    {fmt(Math.abs(l.cents))}
                  </span>
                </div>
              </li>
            )
          })}
        </ol>
        <div
          aria-hidden="true"
          className="mt-[3px] h-2 rounded-[3px]"
          style={{ background: 'radial-gradient(circle at 20% 40%, rgb(255 255 255 / .18) .6px, transparent 1.2px) 0 0 / 5px 4px, linear-gradient(var(--color-bed-top), var(--color-bed-bottom))' }}
        />
        <div className={`mt-1.5 flex justify-between gap-3 text-[12.5px] ${MUTED}`}>
          <span>
            Custo de produção <b className={`num font-medium ${INK}`} data-testid="stat-Custo">{formatBRL(b.totalCostCents)}</b>
          </span>
          <span className={differs ? '' : 'sr-only'}>
            Sugerido <b className={`num font-medium ${INK}`} data-testid="stat-Preço sugerido">{formatBRL(b.suggestedPriceCents)}</b>
          </span>
        </div>
        {(perGram != null || b.minimumCents != null) && (
          <div className={`mt-1 flex flex-wrap justify-between gap-x-3 text-[12.5px] ${MUTED}`}>
            {perGram != null && <span className="num" data-testid="per-gram">{formatBRL(perGram)}/g</span>}
            {b.minimumCents != null && <span data-testid="min-order">Subiu pro mínimo de {formatBRL(b.minimumCents)}</span>}
          </div>
        )}
        {props.onAddLabor && (
          <p className={`mt-2.5 text-[12.5px] ${MUTED}`} data-testid="no-labor">
            Sem mão de obra: o seu tempo (tirar suporte, lixar, embalar) não está no preço.{' '}
            <button type="button" className="rounded font-semibold text-orange-300 hover:underline focus-visible:outline-orange-300" onClick={props.onAddLabor}>
              Incluir acabamento
            </button>
          </p>
        )}
        </div>

        {multi && (
          <ul aria-label="Itens" className="mt-4 list-none border-t border-graphite-line p-0">
            {props.items.map((it, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 border-b border-graphite-line py-2 text-[13.5px]">
                <span className={`min-w-0 truncate ${MUTED}`}>
                  <span className={`num ${INK}`}>{it.quantity}×</span> {it.name}
                </span>
                <span className="shrink-0 text-right">
                  <b className={`num block font-[550] ${INK}`}>{formatBRL(it.subtotalCents)}</b>
                  {it.quantity > 1 && <small className={`num block text-[12px] ${MUTED}`}>{unitPriceText(it.subtotalCents, it.quantity)} cada</small>}
                </span>
              </li>
            ))}
          </ul>
        )}

        {props.frozen ? (
          <p className="mt-5 flex items-baseline justify-between gap-3">
            <span className={`text-[13px] font-medium ${MUTED}`}>Preço final</span>
            <b className="num text-xl [font-weight:650]" data-testid="stat-Preço final">{formatBRL(b.finalPriceCents)}</b>
          </p>
        ) : multi ? null : (
          <>
            <PlateMoneyField cents={b.finalPriceCents} onChange={props.onFinalPrice} pending={pending} />
            {props.overridden && (
              <button type="button" className="mt-1.5 rounded py-0.5 text-[13.5px] font-semibold text-orange-300 hover:underline focus-visible:outline-orange-300" onClick={props.onResetFinal}>
                Voltar ao preço sugerido
              </button>
            )}
          </>
        )}

        {props.onRound && !pending && !props.frozen && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]" role="group" aria-label="Arredondar o preço por unidade para cima">
            <span className={MUTED}>Arredondar</span>
            <button type="button" className={ROUND_BTN} onClick={() => props.onRound?.('whole')}>Inteiro</button>
            <button type="button" className={ROUND_BTN} onClick={() => props.onRound?.('ninety')}>,90</button>
          </div>
        )}

        {props.actions && <div className="mt-5">{props.actions}</div>}
      </section>

      <div
        role="region"
        aria-label="Resumo do preço"
        inert={plateVisible}
        className={`fixed inset-x-2 bottom-[calc(60px+env(safe-area-inset-bottom))] z-[9] flex items-center gap-3 rounded-[14px] py-2.5 pr-3 pl-3.5 transition-[opacity,transform] duration-200 ease-[cubic-bezier(.16,1,.3,1)] md:hidden ${PLATE_SURFACE} ${plateVisible ? 'pointer-events-none translate-y-3 opacity-0' : ''}`}
      >
        {pending && <span className="text-[15px] leading-tight font-semibold">Preencha tempo e gramas</span>}
        <span ref={barPriceRef} hidden={pending} className="text-[26px] leading-none tabular-nums [font-stretch:68%] [font-weight:720]" />
        <span aria-hidden="true" hidden={pending} className="flex h-2 flex-1 gap-px overflow-hidden rounded-[3px]">
          {positive.map((l) => (
            <i
              key={l.key}
              className="block h-full transition-[flex-grow] duration-[280ms] ease-[cubic-bezier(.16,1,.3,1)]"
              style={{ flexGrow: l.cents, backgroundColor: layerColor(l, filamentColor) }}
            />
          ))}
        </span>
        <button
          type="button"
          className="rounded px-1 py-1.5 font-semibold text-orange-300 focus-visible:outline-orange-300"
          onClick={() => plateRef.current?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })}
        >
          Ver detalhes
        </button>
      </div>
    </>
  )
}
