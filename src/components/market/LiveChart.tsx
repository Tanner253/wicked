'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { useMoney } from '@/components/site/Money'
import { MusicSwitch } from '@/components/site/MusicSwitch'
import { supplyOf, type MarketView, type RoundResult } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import type { Prices } from '@/data/price-life'
import { niceTicks, priceAt, spread, thin, type PricePoint } from '@/lib/chart'
import { ago, clock, depth, pct, shortAddress } from '@/lib/format'
import { nextInLine, type Next } from '@/lib/next-in-line'
import { stillNeeds } from '@/lib/pot-fill'
import { carried } from '@/lib/round-text'
import { blockedBy, whyShort, paysOrEnds } from '@/lib/why'
import { LAUNCHED, PRACTICE_RUN } from '@/live/public'
import { TradePops } from './TradePops'

/** The wallet the chart is explaining. */
export interface Focus {
  wallet: string
  /** Its counted average buy, SOL per token. */
  entry: number | null
  drawdownPct: number | null
  buys: readonly { at: number; sol: number }[]
  /** Its very first buy, which may be longer ago than the buys listed. */
  since?: number | null
  /** Its place in line, or the place it was paid at in a past round. */
  place: number | null
  /** What it gets at 0:00, or got. */
  getsSol: number | null
  /** The first rule it doesn't meet, if it isn't in line. */
  waitsFor?: string | null
  /** The price from which down it would be in line, if the price is all that keeps it out. */
  qualifyAt?: number | null
}

interface Props {
  market: MarketView
  prices: Prices
  /** Every round to mark: the latest, and the older ones that paid somebody. */
  rounds: readonly RoundResult[]
  /** The visitor's own wallet, called "You". */
  me: string | null
  ranked: Ranked[]
  focus: Focus | null
  /** A finished round to look into, instead of what is going on now. */
  round: RoundResult | null
  onPick: (wallet: string) => void
  /** Looks into a round, and one of its winners. */
  onRound: (round: number | null, wallet?: string) => void
}

const MIN = 60_000
const DAY = 1440
/** In minutes. After them comes the coin's whole life. */
const RANGES = [30, 60, 180, 360, DAY, 7 * DAY]
/** What the live feed holds by itself. */
const FEED = 360
const ALL = Number.POSITIVE_INFINITY
const KEEP = 'wicked:chart-range'
/** Rounds closer together than this get one mark each instead of a stack of winners. */
const CROWDED = 18
const TOP = 34
const BOTTOM = 46
const CHIP_H = 20
const CHAR = 7.3
/** Winners drawn per round; the rest of a longer line are in the round itself. */
const STACK = 5

/** The prices between two moments, thinned to what the pixels can show, with the price going in. */
function windowOf(prices: readonly PricePoint[], from: number, to: number, max: number): PricePoint[] {
  if (prices.length === 0) return []
  const out = [...thin(prices.filter(p => p.at > from && p.at < to), max)]
  if (prices[0].at <= from) out.unshift({ at: from, price: priceAt(prices, from) })
  return out
}

const minutes = (m: number) => (m === ALL ? 'All' : m >= DAY ? `${m / DAY}d` : m >= 60 ? `${m / 60}h` : `${m}m`)

/** The range picked last time, on any coin. */
function kept(): number | null {
  try {
    const s = localStorage.getItem(KEEP)
    return s === 'all' ? ALL : Number(s) || null
  } catch {
    return null
  }
}

/**
 * The token's market as it happens, drawn like the example on the home page:
 * the price with its top, a bubble for every wallet a round paid, what the
 * deepest wallets under water paid, and one wallet's story in full (green where
 * it bought, red down to the price, amber where the pot pays). Tap a bubble, a
 * wallet or a round to look into it.
 * Single trades are in the list beside it: on the line they buried the story.
 */
export function LiveChart({ market, prices: { points: prices, whole, loading }, rounds, me, ranked, focus, round, onPick, onRound }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [W, setW] = useState(0)
  const [picked, setPicked] = useState<number | null>(kept)
  const pickRange = (r: number) => {
    setPicked(r)
    try {
      localStorage.setItem(KEEP, r === ALL ? 'all' : String(r))
    } catch {
      // Private browsing: it lasts as long as the page.
    }
  }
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
  // On a phone the price tag is as wide as its text: "180.7 SOL" takes more than "$11.1k".
  const gutter = !narrow ? 150 : round ? 62 : Math.max(62, Math.ceil(money.fmt(market.price * supplyOf(market)).length * 6.65) + 20)
  const plotW = Math.max(120, W - gutter)
  const plotH = H - TOP - BOTTOM

  const roundMin = market.rules.roundMinutes
  const { now, price } = market
  const history = prices[0]?.at ?? now
  const age = (now - history) / MIN
  // Those that show less than there is, and then all there is.
  const timed = RANGES.filter(r => r >= roundMin * 2 && (r < age || r === RANGES[0]) && (whole || r <= FEED))
  const ranges = whole || age < FEED * 0.9 ? [...timed, ALL] : timed
  const firstBuy = [...(focus?.buys.map(b => b.at) ?? []), ...(focus?.since ? [focus.since] : [])].reduce<number | null>((a, b) => (a == null ? b : Math.min(a, b)), null)
  // Unless a range was picked: the coin's whole life, until that is longer than a week.
  const range = picked != null && ranges.includes(picked) ? picked : null
  const minutesShown = range ?? (age <= 7 * DAY ? ranges[ranges.length - 1] : timed[timed.length - 1])

  // Live, the right edge is 0:00. In a past round the payout sits a little in from the right, so what came after shows too.
  const span = minutesShown === ALL ? now + market.displayMsLeft - history : minutesShown * MIN
  let to = now + market.displayMsLeft
  let from = Math.max(to - span, Math.min(history, now - 5 * MIN))
  if (round) {
    // Four rounds, or a longer range that was picked, and always back to where its winner bought.
    const reach = Math.max(range == null ? roundMin * 4 * MIN : span, firstBuy != null && firstBuy < round.at ? (round.at - firstBuy) * 1.08 : 0)
    to = Math.min(now, round.at + reach * 0.12)
    from = Math.max(round.at - reach, history)
  }
  if (to - from < MIN) from = to - MIN
  const end = Math.min(now, to)

  const line = windowOf(prices, from, end, Math.max(80, plotW))
  const endPrice = round ? priceAt(prices.length ? prices : [{ at: now, price }], end) : price
  line.push({ at: end, price: endPrice })

  const supply = supplyOf(market)
  const cap = (p: number) => money.fmt(p * supply)
  const high = Math.max(...line.map(p => p.price))
  const lowest = Math.min(...line.map(p => p.price))
  // A wallet that bought before what is shown, at a price this stretch never saw: its loss hangs from the top in view
  // (its gain stands on the low), instead of filling the chart from a line nobody can see the price leave.
  const entry = focus?.entry ?? null
  const early = entry != null && (firstBuy == null || firstBuy < from)
  const slack = (high - lowest) * 0.25
  const above = early && entry > high + slack
  const below = early && entry < lowest - slack
  // With nobody in line and nobody picked, the wallet a dip would reach first.
  const first = !round && !focus ? (nextInLine(ranked, price)[0] ?? null) : null
  // Once somebody is in line, a full pot pays.
  const pays = stillNeeds(market) == null && !market.holdsBack
  // Where the focus wallet, or that one, starts to qualify. Far below everything else it would flatten the chart: then only the sentence says it.
  const target = !round && focus?.qualifyAt && focus.qualifyAt > lowest * 0.5 ? focus.qualifyAt : first && first.at > lowest * 0.7 ? first.at : null
  // Everybody's line gets some room under it, so the price can be seen to reach it.
  const low = Math.min(lowest, entry != null && !below ? entry : lowest, target == null ? lowest : first ? target - (high - target) * 0.14 : target)

  // Wallets under water: the ones in line first, then the deepest still waiting.
  const waiting = round
    ? []
    : ranked
        .filter(r => r.holder.balance > 0 && !r.holder.sold && !r.holder.movedOut && r.verdict.entry != null && (r.verdict.drawdownPct ?? 0) < 0)
        .slice(0, narrow ? 4 : 5)
  // The scale is the price's own. What the others paid may be above it: then they are at the top edge, with an arrow.
  const hi = Math.max(high, entry != null && !above ? Math.min(high * 3, entry) : 0)
  const pad = (hi - low || hi * 0.1 || 1e-12) * 0.08
  const [yLo, yHi] = [Math.max(0, low - pad), hi + pad]
  const x = (t: number) => ((t - from) / (to - from)) * plotW
  const y = (p: number) => TOP + (1 - (Math.min(p, yHi) - yLo) / (yHi - yLo)) * plotH
  const floor = TOP + plotH

  // While payouts are paused: the high that switches them back on. Above what is in view, an arrow at the top says how far up it is.
  const opens = round ? null : (market.until ?? null)
  const opensY = opens == null ? null : opens <= yHi ? y(opens) : TOP - 4

  const pts = line.map(p => [x(p.at), y(p.price)] as const)
  const path = pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('')
  const [nx, ny] = pts[pts.length - 1]

  // The focus wallet: from its first buy on, green while it is up and red while it is down.
  const ey = entry == null ? null : y(above ? high : below ? lowest : entry)
  const turn = above || below ? line.find(p => p.price === (above ? high : lowest))!.at : null
  const startAt = turn ?? (firstBuy != null && firstBuy > from ? firstBuy : from)
  const endAt = round ? Math.min(round.at, end) : end
  const story = ey != null ? [{ at: startAt, price: priceAt(line, startAt) }, ...line.filter(p => p.at > startAt && p.at < endAt), { at: endAt, price: priceAt(line, endAt) }].map(p => [x(p.at), y(p.price)] as const) : []
  const area = (side: 'under' | 'over') =>
    story.length && ey != null
      ? `M${story[0][0].toFixed(1)} ${ey.toFixed(1)}${story.map(([a, b]) => `L${a.toFixed(1)} ${(side === 'under' ? Math.max(b, ey) : Math.min(b, ey)).toFixed(1)}`).join('')}L${story[story.length - 1][0].toFixed(1)} ${ey.toFixed(1)}Z`
      : null
  const buys = (focus?.buys ?? []).filter(b => b.at >= from && b.at <= end).map(b => ({ ...b, x: x(b.at), y: y(priceAt(line, b.at)) }))
  const chips = labelled(buys, narrow ? 1 : 3)
  // The highest price in view.
  const [tx, ty] = pts.reduce((best, p) => (p[1] < best[1] ? p : best), pts[0])

  const between = (roundMin * MIN * plotW) / (to - from)
  const crowded = between < CROWDED
  // The feed has the rounds that paid nobody only for the latest dozen: they are marked where it has all of them.
  const everyRound = !crowded && (market.results[market.results.length - 1]?.at ?? now) <= from + 1.5 * roundMin * MIN
  const ends = rounds.filter(r => r.at > from && r.at < to && (everyRound || round?.round === r.round || winnersOf(r).length > 0))
  const gap = ends.length > 1 ? between : plotW
  const roomy = gap > 96
  const gets = focus?.getsSol != null && focus.getsSol > 0 ? `${round ? (PRACTICE_RUN || round.practice ? 'would get' : 'got') : '#' + focus.place} ${money.fmt(focus.getsSol)}` : null

  // Everyone a round paid, on the price line where it ended: the winner that got the most on the line, the others stacked above it (below it near the top edge).
  const most = Math.max(0, ...ends.flatMap(r => winnersOf(r).map(w => w.sol)))
  const mostPaid = Math.max(0, ...ends.map(paidIn))
  // Zoomed out, a round is one mark, bigger if it paid more.
  const marks = crowded ? ends.filter(r => paidIn(r) > 0).map(r => ({ round: r, x: x(r.at), y: y(priceAt(line, r.at)), r: 4 + 4.5 * Math.sqrt(paidIn(r) / mostPaid) })) : []
  const bubbles = (crowded ? [] : ends).flatMap(r => {
    const paid = winnersOf(r).slice(0, STACK)
    const [rx, ry] = [x(r.at), y(priceAt(line, r.at))]
    const size = (sol: number) => (narrow ? 7 : 8) + 5 * Math.sqrt(most > 0 ? sol / most : 0)
    const tall = paid.reduce((s, w) => s + 2 * size(w.sol) + 2, 0)
    const way = ry - tall < TOP ? 1 : -1
    let at = ry
    return paid.map((w, i) => {
      const r0 = size(w.sol)
      if (i > 0) at += way * (r0 + 1)
      const bubble = { round: r, w, x: rx, y: at, r: r0 }
      at += way * (r0 + 1)
      return bubble
    })
  })

  // Right-hand labels: the price, and each wallet's average buy, moved apart so none overlap.
  const labels = [
    ...(round ? [] : [{ key: 'price', at: ny }]),
    ...waiting.map(r => ({ key: r.holder.wallet, at: y(r.verdict.entry!) })),
  ]
  const placed = spread(labels.map(l => l.at), 23, TOP + 4, floor - 4)
  const labelY = new Map(labels.map((l, i) => [l.key, placed[i]]))

  const tip = hover && hover.x <= x(end) ? { ...hover, at: from + (hover.x / plotW) * (to - from) } : null

  const over = tip && bubbles.find(b => Math.hypot(b.x - tip.x, b.y - tip.y) <= b.r + 3)
  const overMark = tip && marks.reduce<(typeof marks)[number] | null>((best, m) => (Math.hypot(m.x - tip.x, m.y - tip.y) <= m.r + 4 && (!best || Math.abs(m.x - tip.x) < Math.abs(best.x - tip.x)) ? m : best), null)

  // What each round paid, under the chart: the round looked into, then the biggest, as many as fit.
  const tagOf = (r: RoundResult) => (crowded ? money.fmt(paidIn(r)) : paidIn(r) > 0 ? `R${r.round} ${money.fmt(paidIn(r))}` : `R${r.round} –`)
  const spots: { round: number; x: number; w: number }[] = []
  // A tag that would run under what the wallet in focus gets is a dot, like in a tight row.
  const room = plotW - (gets && !round ? chipWidth(gets) + 4 : 0)
  for (const r of [...ends].sort((a, b) => Number(b.round === round?.round) - Number(a.round === round?.round) || paidIn(b) - paidIn(a) || b.at - a.at)) {
    const w = chipWidth(tagOf(r)) / 2
    const at = Math.min(Math.max(x(r.at), w), plotW - w)
    if (r.round === round?.round || ((roomy || paidIn(r) > 0) && at + w < room && spots.every(s => Math.abs(s.x - at) > s.w + w + 4))) spots.push({ round: r.round, x: at, w })
  }
  const tagged = new Set(spots.map(s => s.round))

  const name = focus && (focus.wallet === me ? 'you' : shortAddress(focus.wallet))
  // A past round picks its own stretch unless a range was chosen.
  const shown = round && range == null ? null : minutesShown

  const place = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const at = { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
    setHover(at.x < plotW && at.y > TOP - 20 && at.y < floor ? at : null)
  }

  return (
    <figure className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <figcaption className="min-w-0 text-sm text-ink-2">
          <Caption focus={focus} round={round} me={me} cap={cap} fmt={money.fmt} from={from} why={whyShort(market.blocked ?? blockedBy(ranked), market.rules)} first={first} />
        </figcaption>
        <div className="flex flex-wrap items-center gap-2">
          {round && (
            <button type="button" onClick={() => onRound(null)} className="inline-flex min-h-11 items-center rounded-lg bg-amber px-3 text-xs font-semibold text-abyss sm:min-h-8">
              Back to live
            </button>
          )}
          {LAUNCHED && !round && <MusicSwitch place="chart" />}
          <div role="group" aria-label="Time shown" className="flex rounded-lg border border-line p-0.5 font-mono text-xs">
            {ranges.map(r => (
              <button
                key={r}
                type="button"
                aria-pressed={shown === r}
                title={r === ALL ? 'Since the first trade' : undefined}
                onClick={() => pickRange(r)}
                className={`inline-flex min-h-11 min-w-10 items-center justify-center rounded-md px-2 sm:min-h-7 sm:min-w-0 sm:px-2.5 ${shown === r ? 'bg-ink text-abyss' : 'text-ink-2 hover:text-ink'}`}
              >
                {minutes(r)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div ref={box} className="relative mt-3" style={{ height: H }}>
        {loading && <div className="absolute inset-0 animate-pulse rounded-xl bg-deep/60" aria-busy="true" aria-label="Loading prices" />}
        {W > 0 && !loading && (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            className="block touch-pan-y font-mono select-none"
            role="group"
            aria-label="Price, and what the deepest wallets under water paid. The table below lists every wallet."
            onPointerMove={place}
            onPointerDown={place}
            onPointerLeave={() => setHover(null)}
          >
            {/* Scale: market cap, because that is the number people know a coin by. */}
            {niceTicks(yLo * supply, yHi * supply, narrow ? 3 : 5).map(v => (
              <g key={v}>
                <line x1={0} x2={plotW} y1={y(v / supply)} y2={y(v / supply)} className="stroke-line" />
                <text x={4} y={y(v / supply) - 5} className="fill-ink-3 text-[11px]">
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
                  {paysOrEnds(market)} in {clock(market.displayMsLeft)}
                </text>
              </g>
            )}

            {/* Rounds that have ended. */}
            {ends.map(r => {
              const rx = x(r.at)
              const on = round?.round === r.round
              const paid = winnersOf(r)
              const tag = tagged.has(r.round)
              return (
                <g key={r.round}>
                  <line x1={rx} x2={rx} y1={TOP} y2={floor + 4} className={on ? 'stroke-amber' : 'stroke-amber/45'} strokeWidth={on ? 1.5 : 1} strokeDasharray={on ? undefined : '2 5'} />
                  <Press label={`Look into round ${r.round}`} onPress={() => onRound(on ? null : r.round)}>
                    <rect x={rx - Math.max(14, Math.min(gap / 2, 48))} y={floor} width={Math.max(28, Math.min(gap, 96))} height={26} className="fill-transparent" />
                    {tag ? (
                      <Chip x={rx} y={floor + 4} W={plotW} text={tagOf(r)} className={paid.length ? 'fill-amber' : 'fill-ink-3'} />
                    ) : (
                      <circle cx={rx} cy={floor + 12} r={crowded ? 2.5 : paid.length ? 5 : 3} className={paid.length ? 'fill-amber' : 'fill-ink-3'} />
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
                {!above && !below && <line x1={story[0][0]} x2={round ? x(round.at) : plotW} y1={ey} y2={ey} className="stroke-red" strokeWidth={1.5} strokeDasharray="6 5" />}
              </g>
            )}

            {/* Where the price has to be at 0:00 for the focus wallet to be in line, or for anybody. */}
            {target != null && (
              <g pointerEvents="none">
                <rect x={nx} y={y(target)} width={Math.max(0, plotW - nx)} height={Math.max(0, floor - y(target))} className="fill-mint/20" />
                <line x1={story.length ? story[0][0] : 0} x2={plotW} y1={y(target)} y2={y(target)} className="stroke-mint" strokeWidth={1.5} strokeDasharray="2 5" />
              </g>
            )}

            {opens != null && opensY != null && (
              <g pointerEvents="none">
                {opens <= yHi && <line x1={0} x2={plotW} y1={opensY} y2={opensY} className="stroke-accent-text" strokeWidth={1.5} strokeDasharray="9 5" />}
                <Chip x={plotW} y={opensY + 5} W={plotW - 6} text={`${opens <= yHi ? '' : '↑ '}${narrow ? 'POT OPENS AT' : 'A NEW HIGH OPENS THE POT:'} ${cap(opens)}`} className="fill-accent-text" />
              </g>
            )}

            <path d={path} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" />

            {/* The top of the window. */}
            <g pointerEvents="none">
              <circle cx={tx} cy={ty} r={3.5} className="fill-ink stroke-abyss" strokeWidth={1.5} />
              <Chip x={tx} y={Math.max(TOP - 26, ty - 28)} W={plotW} text={`TOP ${cap(high)}`} className="fill-ink" />
            </g>

            {/* How far down the focus wallet is. */}
            {ey != null && focus?.drawdownPct != null && focus.drawdownPct < 0 && (
              <g pointerEvents="none">
                {(() => {
                  const bx = round ? x(round.at) : nx
                  const by = round ? y(focus.entry! * (1 + focus.drawdownPct / 100)) : ny
                  // Off the top: an arrow says that it goes on.
                  const ty = above ? TOP - 4 : ey
                  return (
                    <>
                      <line x1={bx} x2={bx} y1={ty} y2={by} className="stroke-red" strokeWidth={2} />
                      {above && <path d={`M${bx - 5} ${ty + 6}L${bx} ${ty - 2}L${bx + 5} ${ty + 6}Z`} className="fill-red" />}
                      {by - ty > 24 && <Chip x={bx - 34} y={(ty + by) / 2 - CHIP_H / 2} W={plotW} text={pct(focus.drawdownPct)} className="fill-red" />}
                    </>
                  )
                })()}
              </g>
            )}
            {/* Zoomed out: every round that paid. */}
            {marks.map(m => (
              <Press key={m.round.round} label={`Round ${m.round.round} ${PRACTICE_RUN || m.round.practice ? 'would have paid' : 'paid'} ${winnersOf(m.round).length} wallets ${money.fmt(paidIn(m.round))}`} onPress={() => onRound(m.round.round)}>
                <rect x={m.x - 10} y={m.y - 12} width={20} height={24} className="fill-transparent" />
                <circle cx={m.x} cy={m.y} r={m.r} className="fill-amber stroke-abyss" strokeWidth={1.5} />
              </Press>
            ))}
            {/* The wallets each round paid. */}
            {bubbles.map(b => {
              const on = round ? round.round === b.round.round && focus?.wallet === b.w.wallet : focus?.wallet === b.w.wallet
              const practice = PRACTICE_RUN || b.round.practice != null
              return (
                <Press
                  key={`${b.round.round}-${b.w.wallet}`}
                  label={`Round ${b.round.round}, #${b.w.place} ${shortAddress(b.w.wallet)}: ${pct(b.w.drawdownPct)}, ${practice ? 'would have got' : 'got'} ${money.fmt(b.w.sol)}`}
                  onPress={() => onRound(b.round.round, b.w.wallet)}
                >
                  <rect x={b.x - Math.max(b.r, Math.min(22, gap / 2))} y={b.y - b.r - 1} width={2 * Math.max(b.r, Math.min(22, gap / 2))} height={2 * b.r + 2} className="fill-transparent" />
                  {on && <circle cx={b.x} cy={b.y} r={b.r + 3.5} className="fill-none stroke-ink" strokeWidth={2} />}
                  <circle cx={b.x} cy={b.y} r={b.r} className={`${practice ? 'fill-amber' : 'fill-mint'} stroke-abyss`} strokeWidth={1.5} />
                  <text x={b.x} y={b.y + 4} textAnchor="middle" className="fill-abyss text-[11px] font-bold">
                    {b.w.place}
                  </text>
                </Press>
              )
            })}

            {buys.map((b, i) => (
              <circle key={`${b.at}-${i}`} cx={b.x} cy={b.y} r={5} className="fill-mint stroke-abyss" strokeWidth={2} pointerEvents="none" />
            ))}
            {chips.map((b, i) => (
              <g key={`${b.at}-${i}`} pointerEvents="none">
                <Chip x={b.x} y={Math.abs(b.x - tx) < 100 && b.y - ty < 32 ? b.y + 12 : b.y - 32} W={plotW} text={`BUY ${money.fmt(b.sol)}`} className="fill-mint" />
              </g>
            ))}

            {target != null && (
              <g pointerEvents="none">
                <Chip x={plotW} y={y(target) + CHIP_H + 6 > floor ? y(target) - CHIP_H - 4 : y(target) + 5} W={plotW - 6} text={`${!first ? 'IN LINE' : pays ? 'POT PAYS' : 'FIRST IN LINE'} UNDER ${cap(target)}`} className="fill-mint" />
              </g>
            )}

            {/* Now, or the payout being looked into. */}
            {!round && <TradePops market={market} x={nx} y={ny} up={ny - 4} down={floor - ny} fmt={money.fmt} />}
            {!round && <circle cx={nx} cy={ny} r={4} className="fill-ink stroke-abyss" strokeWidth={2} pointerEvents="none" />}
            {gets && (
              <g pointerEvents="none">
                <Chip
                  x={round ? x(round.at) : plotW}
                  y={round ? TOP - 26 : floor + 4}
                  W={plotW}
                  text={gets}
                  className="fill-amber"
                />
              </g>
            )}

            {/* The right-hand side: today's price and what each wallet under water paid. */}
            {waiting.map(r => {
              const ly = labelY.get(r.holder.wallet)!
              const inLine = r.place != null && r.place <= market.rules.shares.length
              const on = focus?.wallet === r.holder.wallet
              return (
                <Press key={r.holder.wallet} label={`Show wallet ${shortAddress(r.holder.wallet)}, ${pct(r.verdict.drawdownPct)}`} onPress={() => onPick(r.holder.wallet)}>
                  <path d={`M${plotW} ${y(r.verdict.entry!)}L${plotW + 10} ${ly}`} className={inLine ? 'stroke-mint/60' : 'stroke-line-strong'} fill="none" />
                  <rect x={plotW + 10} y={ly - 11} width={gutter - 10} height={22} rx={3} className={on ? 'fill-red' : 'fill-sea'} />
                  <text x={plotW + 16} y={ly + 4} className={`text-[11px] ${on ? 'fill-abyss font-semibold' : inLine ? 'fill-mint' : 'fill-ink-2'}`}>
                    {inLine ? `#${r.place}` : narrow ? '·' : 'waits'}
                    {narrow ? '' : ` ${r.holder.wallet.slice(0, 4)}`}
                  </text>
                  <text x={W - 5} y={ly + 4} textAnchor="end" className={`text-[11px] ${on ? 'fill-abyss font-semibold' : 'fill-red-text'}`}>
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

            {tip && <line x1={tip.x} x2={tip.x} y1={TOP} y2={floor} className="stroke-ink-3" strokeDasharray="2 3" pointerEvents="none" />}
          </svg>
        )}
        {tip && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-line-strong bg-sea px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap text-ink-2"
            style={{ top: Math.max(0, Math.min(tip.y - 52, floor - 60)), ...(tip.x > plotW / 2 ? { right: W - tip.x + 12 } : { left: tip.x + 12 }) }}
          >
            {overMark ? (
              <>
                <span className="block text-ink">
                  Round {overMark.round.round}, {ago(now - overMark.round.at)}
                </span>
                {PRACTICE_RUN || overMark.round.practice ? 'would have paid' : 'paid'} {holders(winnersOf(overMark.round).length)} <span className="text-amber">{money.fmt(paidIn(overMark.round))}</span>
              </>
            ) : over ? (
              <>
                <span className="block text-ink">
                  Round {over.round.round}, #{over.w.place} {shortAddress(over.w.wallet)}
                </span>
                <span className="text-red-text">{pct(over.w.drawdownPct)}</span> {PRACTICE_RUN || over.round.practice ? 'would have got' : 'got'} {money.fmt(over.w.sol)}
              </>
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
        {bubbles.length > 0 && (
          <li>
            <span className={PRACTICE_RUN ? 'text-amber' : 'text-mint'}>①</span> a wallet a round {PRACTICE_RUN ? 'would have paid' : 'paid'}, bigger if it got more{market.rules.shares.length > STACK && `, the first ${STACK} of each round`} (tap it)
          </li>
        )}
        {marks.length > 0 && (
          <li>
            <span className="text-amber">●</span> a round {PRACTICE_RUN ? 'would have paid' : 'paid'}, bigger if it paid more (tap it)
          </li>
        )}
        {above && (
          <li>
            <span className="text-red">■</span> the fall from the top in view: {name} paid more, {cap(entry!)}
          </li>
        )}
        {below && (
          <li>
            <span className="text-mint">■</span> the climb from the low in view: {name} paid less, {cap(entry!)}
          </li>
        )}
        {focus && !above && !below && (
          <>
            <li>
              <span className="text-mint">●</span> where the {bubbles.length > 0 ? 'chosen ' : ''}wallet bought
            </li>
            <li>
              <span className="text-red">- -</span> its counted average buy
            </li>
          </>
        )}
        {!crowded && (
          <li>
            <span className="text-amber">¦</span> a round ended{ends.length > 0 && ' (tap to look into it)'}
          </li>
        )}
        {opens != null && (
          <li>
            <span className="text-accent-text">- -</span> the high to beat: above it, payouts are back on
          </li>
        )}
        {first && target != null && (
          <li>
            <span className="text-mint">··</span> under this at 0:00, somebody is in line{pays && ' and the pot pays'}
          </li>
        )}
        {waiting.length > 0 && <li>right: wallets under water, at what they paid{waiting.some(r => r.verdict.entry! > yHi) && ', or at the top if that is off this chart'} (tap one)</li>}
      </ul>
    </figure>
  )
}

const winnersOf = (r: RoundResult) => (r.winners.length ? r.winners : (r.practice?.winners ?? []))
const paidIn = (r: RoundResult) => winnersOf(r).reduce((s, w) => s + w.sol, 0)
const holders = (n: number) => `${n} ${n === 1 ? 'holder' : 'holders'}`

/** The biggest buys, as many as fit side by side. */
function labelled<T extends { x: number; sol: number }>(buys: T[], most: number): T[] {
  const out: T[] = []
  for (const b of [...buys].sort((a, c) => c.sol - a.sol)) if (out.length < most && out.every(o => Math.abs(o.x - b.x) > 92)) out.push(b)
  return out
}

/** A few round times before now, spaced so their labels don't meet the ends. */
function timeTicks(from: number, end: number, now: number, plotW: number, narrow: boolean): { x: number; label: string }[] {
  const mins = (end - from) / MIN
  const step = [5, 10, 15, 30, 60, 120, 180, 360, 720, DAY, 2 * DAY, 5 * DAY, 10 * DAY, 30 * DAY, 90 * DAY].find(s => mins / s <= (narrow ? 3 : 6)) ?? 365 * DAY
  const last = Math.ceil((now - end) / MIN / step) * step
  const out: { x: number; label: string }[] = []
  for (let m = last; now - m * MIN >= from; m += step) {
    const at = now - m * MIN
    const x = ((at - from) / (Math.max(end, at) - from || 1)) * plotW
    out.push({ x: x, label: m === 0 ? 'now' : m >= 2 * DAY && m % DAY === 0 ? `${m / DAY}d ago` : m >= 60 && m % 30 === 0 ? `${m / 60}h ago` : `${m}m ago` })
  }
  return out.filter(t => t.x > 24 && t.x < plotW - 44)
}

const chipWidth = (text: string) => Math.round(text.length * CHAR + 12)

function Chip({ x, y, text, className, W }: { x: number; y: number; text: string; className: string; W: number }) {
  const w = chipWidth(text)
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

/** The picture in one or two sentences, for the wallet in focus. */
function Caption({ focus, round, me, cap, fmt, from, why, first }: { focus: Focus | null; round: RoundResult | null; me: string | null; cap: (p: number) => string; fmt: (n: number) => string; from: number; why: string | null; first: Next | null }) {
  if (!focus) {
    if (round) return <>Round {round.round}: {carried(round, fmt)}</>
    return (
      <>
        If the price stays here, nobody qualifies at 0:00{why && `: ${why}`}.
        {first && (
          <>
            {' '}
            The first gets in line under <strong className="font-semibold text-mint">{cap(first.at)}</strong>
            {first.away >= 0.05 && <>, {depth(first.away)} lower</>}.
          </>
        )}
      </>
    )
  }
  const who = <strong className="font-mono font-semibold text-ink">{focus.wallet === me ? 'You' : shortAddress(focus.wallet)}</strong>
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
      {/* The box above the chart has already told the visitor's own. */}
      {focus.qualifyAt && focus.wallet !== me ? (
        <>
          {' '}
          In line from <strong className="font-semibold text-mint">{cap(focus.qualifyAt)}</strong> down.
        </>
      ) : null}
      {focus.getsSol != null && focus.getsSol > 0 && (
        <>
          {' '}
          {PRACTICE_RUN ? 'Would get' : 'Gets'} <strong className="font-semibold text-amber">{fmt(focus.getsSol)}</strong> at 0:00 if the price stays here.
        </>
      )}
    </>
  )
}
