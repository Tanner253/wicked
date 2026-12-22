'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useMoney } from '@/components/site/Money'
import type { MarketView, RoundResult, TradeMark } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import { TOKEN_SUPPLY } from '@/demo/tokens'
import { niceTicks, priceAt, spread, type PricePoint } from '@/lib/chart'
import { ago, clock, pct, shortAddress } from '@/lib/format'
import { PRACTICE_RUN } from '@/live/public'

/** The wallet the chart is explaining. */
export interface Focus {
  wallet: string
  /** Its counted average buy, SOL per token. */
  entry: number | null
  drawdownPct: number | null
  buys: readonly { at: number; sol: number }[]
  /** Its place in line, or the place it was paid at in a past round. */
  place: number | null
  /** What it gets at 0:00, or got. */
  getsSol: number | null
  /** The first rule it doesn't meet, if it isn't in line. */
  waitsFor?: string | null
}

interface Props {
  market: MarketView
  ranked: Ranked[]
  focus: Focus | null
  /** A finished round to look into, instead of what is going on now. */
  round: RoundResult | null
  onPick: (wallet: string) => void
  onRound: (round: number | null) => void
}

const MIN = 60_000
const RANGES = [30, 60, 180, 360]
const TOP = 34
const BOTTOM = 46
const CHIP_H = 20
const CHAR = 7.3

/** Everything drawn before `at` that a line of samples needs, thinned to about one point per pixel. */
function windowOf(prices: readonly PricePoint[], from: number, to: number, max: number): PricePoint[] {
  if (prices.length === 0) return []
  const inside = prices.filter(p => p.at > from && p.at < to)
  const step = Math.max(1, Math.ceil(inside.length / max))
  const out = inside.filter((_, i) => i % step === 0 || i === inside.length - 1)
  if (prices[0].at <= from) out.unshift({ at: from, price: priceAt(prices, from) })
  return out
}

const minutes = (m: number) => (m >= 60 ? `${m / 60}h` : `${m}m`)

/**
 * The token's market as it happens, drawn like the example on the home page:
 * the price, every recent buy and sell, the average buy of each wallet under
 * water, the round ends, and one wallet's story in full (green where it bought,
 * red down to the price, amber where the pot pays). Tap a wallet, a trade or a
 * round to look into it.
 */
export function LiveChart({ market, ranked, focus, round, onPick, onRound }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(0)
  const [range, setRange] = useState<number | null>(null)
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  const money = useMoney()

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setW(el.clientWidth)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  const narrow = W < 640
  const H = Math.round(Math.min(480, Math.max(320, W * 0.5)))
  const gutter = narrow ? 62 : 150
  const plotW = Math.max(120, W - gutter)
  const plotH = H - TOP - BOTTOM

  const roundMin = market.rules.roundMinutes
  const ranges = RANGES.filter(r => r >= roundMin * 2)
  const { now, price, prices } = market
  const history = prices[0]?.at ?? now
  const firstBuy = focus?.buys.length ? Math.min(...focus.buys.map(b => b.at)) : null
  // Unless a range was picked: four rounds, or as far back as it takes to show where the wallet bought.
  const reachBack = firstBuy != null && firstBuy > now - ranges[ranges.length - 1] * MIN ? ((now + market.displayMsLeft - firstBuy) / MIN) * 1.05 : 0
  const minutesShown = range ?? ranges.find(r => r >= Math.max(roundMin * 4, reachBack)) ?? ranges[ranges.length - 1]

  // Live, the right edge is 0:00. In a past round the payout sits a little in from the right, so what came after shows too.
  const span = minutesShown * MIN
  let to = now + market.displayMsLeft
  let from = Math.max(to - span, Math.min(history, now - 5 * MIN))
  if (round) {
    const reach = Math.max(span, firstBuy != null ? (round.at - firstBuy) * 1.15 : 0)
    to = Math.min(now, round.at + reach * 0.12)
    from = Math.max(round.at - Math.min(reach, 12 * 60 * MIN), history)
  }
  if (to - from < MIN) from = to - MIN
  const end = Math.min(now, to)

  const line = windowOf(prices, from, end, Math.max(80, plotW))
  const endPrice = round ? priceAt(prices.length ? prices : [{ at: now, price }], end) : price
  line.push({ at: end, price: endPrice })

  const cap = (p: number) => money.fmt(p * TOKEN_SUPPLY)
  const high = Math.max(...line.map(p => p.price))
  const low = Math.min(...line.map(p => p.price))

  // Wallets under water: the ones in line first, then the deepest still waiting.
  const waiting = round
    ? []
    : ranked
        .filter(r => r.holder.balance > 0 && !r.holder.sold && !r.holder.movedOut && r.verdict.entry != null && (r.verdict.drawdownPct ?? 0) < 0)
        .slice(0, narrow ? 5 : 8)
  const entries = waiting.map(r => r.verdict.entry!).concat(focus?.entry ? [focus.entry] : [])
  // One bag bought far above everything else would flatten the chart: past three times the price it is drawn at the top edge.
  const hi = Math.max(high, Math.min(high * 3, Math.max(0, ...entries)))
  const pad = (hi - low || hi * 0.1 || 1e-12) * 0.08
  const [yLo, yHi] = [Math.max(0, low - pad), hi + pad]
  const x = (t: number) => ((t - from) / (to - from)) * plotW
  const y = (p: number) => TOP + (1 - (Math.min(p, yHi) - yLo) / (yHi - yLo)) * plotH
  const floor = TOP + plotH

  const pts = line.map(p => [x(p.at), y(p.price)] as const)
  const path = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('')
  const [nx, ny] = pts[pts.length - 1]

  // The focus wallet: from its first buy on, green while it is up and red while it is down.
  const ey = focus?.entry ? y(focus.entry) : null
  const startAt = firstBuy != null && firstBuy > from ? firstBuy : from
  const endAt = round ? Math.min(round.at, end) : end
  const story = ey != null ? [{ at: startAt, price: priceAt(line, startAt) }, ...line.filter(p => p.at > startAt && p.at < endAt), { at: endAt, price: priceAt(line, endAt) }].map(p => [x(p.at), y(p.price)] as const) : []
  const area = (side: 'under' | 'over') =>
    story.length && ey != null
      ? `M${story[0][0].toFixed(1)} ${ey.toFixed(1)}${story.map(([a, b]) => `L${a.toFixed(1)} ${(side === 'under' ? Math.max(b, ey) : Math.min(b, ey)).toFixed(1)}`).join('')}L${story[story.length - 1][0].toFixed(1)} ${ey.toFixed(1)}Z`
      : null
  const buys = (focus?.buys ?? []).filter(b => b.at >= from && b.at <= end).map(b => ({ ...b, x: x(b.at), y: y(priceAt(line, b.at)) }))
  const chips = labelled(buys, narrow ? 1 : 3)

  const trades = market.trades.filter(t => t.at > from && t.at <= end).map(t => ({ t, x: x(t.at), y: y(priceAt(line, t.at)), r: Math.min(9, 3 + Math.sqrt(Math.max(0, t.sol)) * 2.6) }))
  const ends = market.results.filter(r => r.at > from && r.at < to)
  const gap = ends.length > 1 ? (roundMin * MIN * plotW) / (to - from) : plotW
  const roomy = gap > 96

  // Right-hand labels: the price, and each wallet's average buy, moved apart so none overlap.
  const labels = [
    ...(round ? [] : [{ key: 'price', at: ny }]),
    ...waiting.map(r => ({ key: r.holder.wallet, at: y(r.verdict.entry!) })),
  ]
  const placed = spread(labels.map(l => l.at), 23, TOP + 4, floor - 4)
  const labelY = new Map(labels.map((l, i) => [l.key, placed[i]]))

  const near = hover ? nearest(trades, hover) : null
  const tip = hover && hover.x <= x(end) ? { ...hover, at: from + (hover.x / plotW) * (to - from) } : null

  const place = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const at = { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
    setHover(at.x < plotW && at.y > TOP - 20 && at.y < floor ? at : null)
  }

  return (
    <figure className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <figcaption className="min-w-0 text-sm text-ink-2">
          <Caption focus={focus} round={round} market={market} cap={cap} fmt={money.fmt} from={from} />
        </figcaption>
        <div className="flex items-center gap-2">
          {round && (
            <button type="button" onClick={() => onRound(null)} className="inline-flex min-h-11 items-center rounded-lg bg-amber px-3 text-xs font-semibold text-abyss sm:min-h-8">
              Back to live
            </button>
          )}
          <div role="group" aria-label="Time shown" className="flex rounded-lg border border-line p-0.5 font-mono text-xs">
            {ranges.map(r => (
              <button
                key={r}
                type="button"
                aria-pressed={minutesShown === r}
                onClick={() => setRange(r)}
                className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md px-2.5 sm:min-h-7 sm:min-w-0 ${minutesShown === r ? 'bg-ink text-abyss' : 'text-ink-2 hover:text-ink'}`}
              >
                {minutes(r)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div ref={box} className="relative mt-3" style={{ height: H }}>
        {W > 0 && (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            className="block touch-pan-y font-mono select-none"
            role="group"
            aria-label="Price, trades and the average buys of wallets under water. The table below lists every wallet."
            onPointerMove={place}
            onPointerDown={place}
            onPointerLeave={() => setHover(null)}
            onClick={() => near?.t.wallet && onPick(near.t.wallet)}
          >
            {/* Scale: market cap, because that is the number people know a coin by. */}
            {niceTicks(yLo * TOKEN_SUPPLY, yHi * TOKEN_SUPPLY, narrow ? 3 : 5).map(v => (
              <g key={v}>
                <line x1={0} x2={plotW} y1={y(v / TOKEN_SUPPLY)} y2={y(v / TOKEN_SUPPLY)} className="stroke-line" />
                <text x={4} y={y(v / TOKEN_SUPPLY) - 5} className="fill-ink-3 text-[11px]">
                  {money.fmt(v)}
                </text>
              </g>
            ))}

            {/* The time left before 0:00. */}
            {!round && plotW - nx > 1 && (
              <g>
                <rect x={nx} y={TOP} width={plotW - nx} height={plotH} className="fill-amber/[0.07]" />
                <line x1={plotW} x2={plotW} y1={TOP - 8} y2={floor} className="stroke-amber" strokeWidth={1.5} />
                <text x={plotW - 6} y={TOP - 14} textAnchor="end" className="fill-amber text-[13px] font-semibold tabular">
                  {PRACTICE_RUN ? 'ends' : 'pays'} in {clock(market.displayMsLeft)}
                </text>
              </g>
            )}

            {/* Rounds that have ended. */}
            {ends.map(r => {
              const rx = x(r.at)
              const on = round?.round === r.round
              const paid = winnersOf(r)
              const text = paid.length ? `${on || roomy ? `R${r.round} ` : ''}${money.fmt(paid.reduce((s, w) => s + w.sol, 0))}` : `R${r.round} –`
              return (
                <g key={r.round}>
                  <line x1={rx} x2={rx} y1={TOP} y2={floor + 4} className={on ? 'stroke-amber' : 'stroke-amber/45'} strokeWidth={on ? 1.5 : 1} strokeDasharray={on ? undefined : '2 5'} />
                  <Press label={`Look into round ${r.round}`} onPress={() => onRound(on ? null : r.round)}>
                    <rect x={rx - Math.max(14, Math.min(gap / 2, 48))} y={floor} width={Math.max(28, Math.min(gap, 96))} height={26} className="fill-transparent" />
                    {on || roomy ? (
                      <Chip x={rx} y={floor + 4} W={plotW} text={text} className={paid.length ? 'fill-amber' : 'fill-ink-3'} />
                    ) : (
                      <circle cx={rx} cy={floor + 12} r={paid.length ? 5 : 3} className={paid.length ? 'fill-amber' : 'fill-ink-3'} />
                    )}
                  </Press>
                </g>
              )
            })}

            {/* The focus wallet, under the price line. */}
            {ey != null && (
              <g pointerEvents="none">
                <path d={area('over')!} className="fill-mint/15" />
                <path d={area('under')!} className="fill-red/20" />
                <line x1={story[0][0]} x2={round ? x(round.at) : plotW} y1={ey} y2={ey} className="stroke-red" strokeWidth={1.5} strokeDasharray="6 5" />
              </g>
            )}

            <path d={path} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" />

            {/* Every recent trade: up for a buy, down for a sale, bigger for more SOL. */}
            {trades.map(({ t, x: tx, y: ty, r }) => {
              const mine = t.wallet != null && t.wallet === focus?.wallet
              const s = mine ? r + 2 : r
              const d = t.side === 'buy' ? `M${tx} ${ty - s}L${tx + s} ${ty + s * 0.75}H${tx - s}Z` : `M${tx} ${ty + s}L${tx + s} ${ty - s * 0.75}H${tx - s}Z`
              return (
                <g key={t.id} pointerEvents="none">
                  {!round && now - t.at < 4_000 && <circle cx={tx} cy={ty} r={7} className={`svg-burst fill-none ${t.side === 'buy' ? 'stroke-mint' : 'stroke-red'}`} strokeWidth={2} />}
                  <path d={d} className={`${t.buyback ? 'fill-accent-text' : t.side === 'buy' ? 'fill-mint' : 'fill-red'} stroke-abyss`} strokeWidth={1.5} opacity={focus && !mine ? 0.75 : 1} />
                </g>
              )
            })}

            {/* How far down the focus wallet is. */}
            {ey != null && focus?.drawdownPct != null && focus.drawdownPct < 0 && (
              <g pointerEvents="none">
                {(() => {
                  const bx = round ? x(round.at) : nx
                  const by = round ? y(focus.entry! * (1 + focus.drawdownPct / 100)) : ny
                  return (
                    <>
                      <line x1={bx} x2={bx} y1={ey} y2={by} className="stroke-red" strokeWidth={2} />
                      {by - ey > 24 && <Chip x={bx - 34} y={(ey + by) / 2 - CHIP_H / 2} W={plotW} text={pct(focus.drawdownPct)} className="fill-red" />}
                    </>
                  )
                })()}
              </g>
            )}
            {buys.map((b, i) => (
              <circle key={`${b.at}-${i}`} cx={b.x} cy={b.y} r={5} className="fill-mint stroke-abyss" strokeWidth={2} pointerEvents="none" />
            ))}
            {chips.map((b, i) => (
              <g key={`${b.at}-${i}`} pointerEvents="none">
                <Chip x={b.x} y={Math.max(TOP - 26, b.y - 32)} W={plotW} text={`BUY ${money.fmt(b.sol)}`} className="fill-mint" />
              </g>
            ))}

            {/* Now, or the payout being looked into. */}
            {!round && <circle cx={nx} cy={ny} r={4} className="fill-ink stroke-abyss" strokeWidth={2} pointerEvents="none" />}
            {focus?.getsSol != null && focus.getsSol > 0 && (
              <g pointerEvents="none">
                <Chip
                  x={round ? x(round.at) : plotW}
                  y={round ? TOP - 26 : floor + 4}
                  W={plotW}
                  text={`${round ? (PRACTICE_RUN || round.practice ? 'would get' : 'got') : '#' + focus.place} ${money.fmt(focus.getsSol)}`}
                  className="fill-amber"
                />
              </g>
            )}

            {/* The right-hand side: today's price and what each wallet under water paid. */}
            {waiting.map(r => {
              const ly = labelY.get(r.holder.wallet)!
              const inLine = r.place != null && r.place <= market.rules.shares.length
              const on = focus?.wallet === r.holder.wallet
              const over = r.verdict.entry! > yHi
              return (
                <Press key={r.holder.wallet} label={`Show wallet ${shortAddress(r.holder.wallet)}, ${pct(r.verdict.drawdownPct)}`} onPress={() => onPick(r.holder.wallet)}>
                  <path d={`M${plotW} ${y(r.verdict.entry!)}L${plotW + 10} ${ly}`} className={inLine ? 'stroke-mint/60' : 'stroke-line-strong'} fill="none" />
                  <rect x={plotW + 10} y={ly - 11} width={gutter - 10} height={22} rx={3} className={on ? 'fill-red' : 'fill-sea'} />
                  <text x={plotW + 16} y={ly + 4} className={`text-[11px] ${on ? 'fill-abyss font-semibold' : inLine ? 'fill-mint' : 'fill-ink-2'}`}>
                    {inLine ? `#${r.place}` : narrow ? '·' : 'waits'}
                    {narrow ? '' : ` ${r.holder.wallet.slice(0, 4)}`}
                  </text>
                  <text x={W - 5} y={ly + 4} textAnchor="end" className={`text-[11px] ${on ? 'fill-abyss font-semibold' : 'fill-red-text'}`}>
                    {over ? '↑' : ''}
                    {narrow ? `${Math.round(r.verdict.drawdownPct!)}%` : pct(r.verdict.drawdownPct)}
                  </text>
                </Press>
              )
            })}
            {!round && (
              <g pointerEvents="none">
                <path d={`M${plotW} ${ny}L${plotW + 10} ${labelY.get('price')!}`} className="stroke-ink-3" fill="none" />
                <rect x={plotW + 10} y={labelY.get('price')! - 11} width={gutter - 10} height={22} rx={3} className="fill-ink" />
                <text x={narrow ? W - 5 : plotW + 16} y={labelY.get('price')! + 4} textAnchor={narrow ? 'end' : 'start'} className="fill-abyss text-[11px] font-semibold">
                  {narrow ? cap(price) : `now ${cap(price)}`}
                </text>
              </g>
            )}

            {/* Time along the bottom. */}
            {timeTicks(from, end, now, plotW, narrow).map(t => (
              <text key={t.label} x={t.x} y={H - 4} textAnchor="middle" className="fill-ink-3 text-[11px]">
                {t.label}
              </text>
            ))}
            {!round && (
              <text x={plotW} y={H - 4} textAnchor="end" className="fill-amber text-[11px]">
                0:00
              </text>
            )}

            {tip && (
              <g pointerEvents="none">
                <line x1={near ? near.x : tip.x} x2={near ? near.x : tip.x} y1={TOP} y2={floor} className="stroke-ink-3" strokeDasharray="2 3" />
                {near && <circle cx={near.x} cy={near.y} r={near.r + 4} className="fill-none stroke-ink" strokeWidth={1.5} />}
              </g>
            )}
          </svg>
        )}
        {tip && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-line-strong bg-sea px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap text-ink-2"
            style={{ top: Math.max(0, Math.min(tip.y - 52, floor - 60)), ...(tip.x > plotW / 2 ? { right: W - tip.x + 12 } : { left: tip.x + 12 }) }}
          >
            {near ? (
              <TradeTip t={near.t} fmt={money.fmt} now={now} />
            ) : (
              <>
                <span className="block text-ink">{cap(priceAt(line, tip.at))} market cap</span>
                <span>{ago(now - tip.at)}</span>
              </>
            )}
          </div>
        )}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-ink-3">
        <li>
          <span className="text-mint">▲</span> buy
        </li>
        <li>
          <span className="text-red">▼</span> sale
        </li>
        <li>
          <span className="text-red">- -</span> the wallet&rsquo;s counted average buy
        </li>
        <li>
          <span className="text-amber">¦</span> a round ended{ends.length > 0 && ' (tap to look into it)'}
        </li>
        {!round && <li>right: wallets under water, at what they paid (tap one)</li>}
      </ul>
    </figure>
  )
}

const winnersOf = (r: RoundResult) => (r.winners.length ? r.winners : (r.practice?.winners ?? []))

function nearest<T extends { x: number; y: number }>(list: T[], to: { x: number; y: number }): T | null {
  let best: T | null = null
  let least = 18
  for (const p of list) {
    const d = Math.hypot(p.x - to.x, (p.y - to.y) * 0.6)
    if (d < least) [best, least] = [p, d]
  }
  return best
}

/** The biggest buys, as many as fit side by side. */
function labelled<T extends { x: number; sol: number }>(buys: T[], most: number): T[] {
  const out: T[] = []
  for (const b of [...buys].sort((a, c) => c.sol - a.sol)) if (out.length < most && out.every(o => Math.abs(o.x - b.x) > 92)) out.push(b)
  return out
}

/** A few round times before now, spaced so their labels don't meet the ends. */
function timeTicks(from: number, end: number, now: number, plotW: number, narrow: boolean): { x: number; label: string }[] {
  const mins = (end - from) / MIN
  const step = [5, 10, 15, 30, 60, 120, 180].find(s => mins / s <= (narrow ? 3 : 6)) ?? 360
  const last = Math.ceil((now - end) / MIN / step) * step
  const out: { x: number; label: string }[] = []
  for (let m = last; now - m * MIN >= from; m += step) {
    const at = now - m * MIN
    const x = ((at - from) / (Math.max(end, at) - from || 1)) * plotW
    out.push({ x: x, label: m === 0 ? 'now' : m >= 60 && m % 60 === 0 ? `${m / 60}h ago` : `${m}m ago` })
  }
  return out.filter(t => t.x > 24 && t.x < plotW - 44)
}

function Chip({ x, y, text, className, W }: { x: number; y: number; text: string; className: string; W: number }) {
  const w = Math.round(text.length * CHAR + 12)
  const left = Math.min(Math.max(x - w / 2, 0), W - w)
  return (
    <g transform={`translate(${left.toFixed(1)} ${y.toFixed(1)})`}>
      <rect width={w} height={CHIP_H} rx={3} className={className} />
      <text x={w / 2} y={14} textAnchor="middle" className="fill-abyss text-[12px] font-semibold">
        {text}
      </text>
    </g>
  )
}

/** Something in the drawing that can be tapped, or reached and pressed with the keyboard. */
function Press({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-accent-text focus-visible:[&>rect]:stroke-2"
      onClick={e => {
        e.stopPropagation()
        onPress()
      }}
      onKeyDown={e => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        onPress()
      }}
    >
      {children}
    </g>
  )
}

function TradeTip({ t, fmt, now }: { t: TradeMark; fmt: (n: number) => string; now: number }) {
  return (
    <>
      <span className={`block ${t.side === 'buy' ? 'text-mint' : 'text-red-text'}`}>
        {t.buyback ? 'Buyback' : t.side === 'buy' ? 'Bought' : 'Sold'} {fmt(t.sol)}
      </span>
      <span>
        {t.wallet ? shortAddress(t.wallet) : t.buyback ? 'to burn' : 'an early holder'} · {ago(now - t.at)}
      </span>
    </>
  )
}

/** The picture in one or two sentences, for the wallet in focus. */
function Caption({ focus, round, market, cap, fmt, from }: { focus: Focus | null; round: RoundResult | null; market: MarketView; cap: (p: number) => string; fmt: (n: number) => string; from: number }) {
  if (!focus) return round ? <>Round {round.round}: nobody qualified, so the pot carried over.</> : <>Nobody qualifies yet. The pot rolls over unless someone does by 0:00.</>
  const who = <strong className="font-mono font-semibold text-ink">{focus.wallet === market.youAddress ? 'You' : shortAddress(focus.wallet)}</strong>
  const earlier = focus.buys.length > 0 && focus.buys.every(b => b.at < from)
  if (round) {
    return (
      <>
        Round {round.round}: {who} was <span className="text-red-text">{pct(focus.drawdownPct)}</span> against its average buy and {PRACTICE_RUN || round.practice ? 'would have got' : 'got'}{' '}
        <strong className="font-semibold text-amber">{fmt(focus.getsSol ?? 0)}</strong>.
      </>
    )
  }
  return (
    <>
      {focus.place != null && focus.getsSol != null ? <>#{focus.place} in line: </> : null}
      {who}
      {focus.entry ? (
        <>
          {' '}
          bought at {cap(focus.entry)} on average{earlier ? ', before this chart starts' : ''}. Now{' '}
          <span className={(focus.drawdownPct ?? 0) < 0 ? 'text-red-text' : 'text-mint'}>{pct(focus.drawdownPct)}</span>.
        </>
      ) : (
        <> has no counted buys.</>
      )}
      {focus.waitsFor && <> Not in line: {focus.waitsFor.toLowerCase()}.</>}
      {focus.getsSol != null && focus.getsSol > 0 && (
        <>
          {' '}
          {PRACTICE_RUN ? 'Would get' : 'Gets'} <strong className="font-semibold text-amber">{fmt(focus.getsSol)}</strong> if it ended now.
        </>
      )}
    </>
  )
}
