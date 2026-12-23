'use client'

import { stillNeeds } from '@/lib/pot-fill'
import { paysOrEnds } from '@/lib/why'
import Link from 'next/link'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { splitPot } from '@/engine/payout'
import { winners } from '@/engine/ranking'
import { useMoney } from '@/components/site/Money'
import { marketCap } from '@/data/view'
import { axisLabels, chartFrom, chartGeometry } from '@/lib/chart'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { clock, depth, pct, shortAddress, sol } from '@/lib/format'
import { GOT, got } from '@/lib/got'
import { nextInLine } from '@/lib/next-in-line'

const W = 480
const H = 190
const SAMPLES = 160

/**
 * The hero instrument for $WICK, drawn like a share card but live: where the
 * wallet first in line bought (green), how far the price has fallen below its
 * average buy (red), and the payout waiting at 0:00 on the right edge (amber),
 * with the empty stretch before it as the time left on the clock.
 */
export function HeroLive() {
  const listing = useListing(FEATURED_SLUG)
  const m = listing?.market
  const money = useMoney()

  if (!m) return <div aria-hidden className="h-[25rem] rounded-xl border border-line bg-deep" />

  const line = winners(m.ranked(), m.rules)
  const first = line[0]
  const next = first ? undefined : nextInLine(m.ranked(), m.price)[0]
  // Until the pot is full, the amounts are for the smallest one that pays.
  const needs = stillNeeds(m)
  const pot = needs ?? m.pot
  const pay = splitPot(pot, line.length, m.rules, line.map(r => r.verdict.lossSol)).winners
  // A place paid less than its full share was capped at what that wallet is down.
  const full = splitPot(pot, line.length, m.rules).winners
  const capped = pay.map((p, i) => p < (full[i] ?? 0) * 0.9995)
  const payoutAt = m.now + m.displayMsLeft
  const buys = first ? m.buysOf(first.holder.wallet).map(b => b.at) : []
  const from = chartFrom(payoutAt, buys, m.prices[0]?.at ?? m.now)
  const window = m.prices.filter(p => p.at >= from)
  const step = Math.max(1, Math.ceil(window.length / SAMPLES))
  const prices = window.filter((_, i) => i % step === 0 || i === window.length - 1)
  if (prices.at(-1)?.at !== m.now) prices.push({ at: m.now, price: m.price })
  // Nobody in line: the price that would put somebody there, unless it is so far down that it would flatten the chart.
  const dip = next && next.away >= 0.05 && next.at > m.price * 0.7 ? next.at : null
  const g = chartGeometry({ prices, from, to: payoutAt, entry: first?.verdict.entry ?? null, buys, dip }, W, H)
  const under = dip && `${needs == null ? 'POT PAYS' : 'FIRST IN LINE'} UNDER ${money.fmt(marketCap(m, dip))}`
  const [left, mid] = axisLabels(from, payoutAt)
  const buy = g.buys[g.topBuy]
  const [nx, ny] = g.end
  // Near the right edge the label goes on the other side, or it would run out of the card.
  const side = nx + 60 > W ? -1 : 1
  const deep = g.entryY !== null && ny > g.entryY + 10

  return (
    <section aria-label={`$${listing.token.ticker} right now`} className="rounded-xl border border-line bg-deep">
      <header className="flex items-baseline justify-between border-b border-line px-4 py-3 font-mono text-xs">
        <span className="text-ink-2">
          <span className="text-ink">${listing.token.ticker}</span> · round {m.round}
          {(!IS_LIVE || PRACTICE_RUN) && <span className="ml-2 rounded bg-amber/15 px-1.5 py-0.5 text-[11px] text-amber">{PRACTICE_RUN ? 'practice, not ours' : 'demo'}</span>}
        </span>
        <span className="text-ink-3">
          {paysOrEnds(m)} in <span className="text-sm text-amber tabular">{clock(m.displayMsLeft)}</span>
        </span>
      </header>

      <div className="px-4 pt-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-ink-3">
          <span>
            <span className="text-ink">—</span> price
          </span>
          {first && <span className="text-red">- - counted avg buy</span>}
          {buy && <span className="text-mint">● buy</span>}
          {first && <span className="text-amber">● payout</span>}
          {under && <span className="text-mint">·· under this, somebody is in line</span>}
        </div>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="mt-2 block w-full overflow-visible font-mono"
          role="img"
          aria-label={
            first
              ? `${shortAddress(first.holder.wallet)} bought near the top and is ${pct(first.verdict.drawdownPct)} against its counted average buy. ${needs != null ? `It is first in line for the pot, which pays once it holds ${needs} SOL.` : `If the price stays here it gets ${sol(pay[0] ?? 0)} SOL at 0:00.`}`
              : 'Price over the last hour. Nobody qualifies yet.'
          }
        >
          {[0.25, 0.5, 0.75].map(k => (
            <line key={k} x1={0} x2={W} y1={H * k} y2={H * k} className="stroke-line" strokeWidth={1} />
          ))}
          {/* Time left on the clock: the stretch between now and 0:00. */}
          <rect x={nx} y={0} width={Math.max(0, g.payoutX - nx)} height={H} className="fill-amber/5" />
          <line x1={g.payoutX} x2={g.payoutX} y1={0} y2={H} className="stroke-amber" strokeWidth={1} strokeDasharray="2 4" />
          {g.dipY !== null && under && (
            <>
              <rect x={nx} y={g.dipY} width={Math.max(0, g.payoutX - nx)} height={H - g.dipY} className="fill-mint/20" />
              <line x1={0} x2={g.payoutX} y1={g.dipY} y2={g.dipY} className="stroke-mint" strokeWidth={1.5} strokeDasharray="2 5" />
              <g transform={`translate(${g.payoutX - under.length * 6.7 - 18} ${Math.min(H - 17, g.dipY + 5)})`}>
                <rect width={under.length * 6.7 + 12} height={17} rx={3} className="fill-mint" />
                <text x={6} y={12} className="fill-deep text-[11px] font-semibold">
                  {under}
                </text>
              </g>
            </>
          )}
          {g.under && <path d={g.under} className="fill-red/15" />}
          {g.entryY !== null && <line x1={g.entryX} x2={W} y1={g.entryY} y2={g.entryY} className="stroke-red" strokeWidth={1.5} strokeDasharray="5 5" />}
          <path d={g.line} fill="none" className="stroke-ink" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {deep && (
            <>
              <path d={`M${nx + side * 6} ${g.entryY}H${nx + side * 2}V${ny}H${nx + side * 6}`} fill="none" className="stroke-red" strokeWidth={1.5} />
              <text x={nx + side * 10} y={(g.entryY! + ny) / 2 + 4} textAnchor={side < 0 ? 'end' : 'start'} strokeWidth={4} paintOrder="stroke" className="fill-red-text stroke-deep text-[11px] font-semibold">
                {pct(first!.verdict.drawdownPct)}
              </text>
            </>
          )}
          {g.buys.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={4.5} className="fill-mint stroke-deep" strokeWidth={2} />
          ))}
          {buy && first && (
            <g transform={`translate(${Math.min(Math.max(buy[0] - 8, 0), W - 112)} ${Math.max(0, buy[1] - 26)})`}>
              <rect width={112} height={17} rx={3} className="fill-mint" />
              <text x={6} y={12} className="fill-deep text-[11px] font-semibold">
                BUY · {shortAddress(first.holder.wallet)}
              </text>
            </g>
          )}
          <circle cx={nx} cy={ny} r={3.5} className="fill-ink" />
          {first && needs == null && (
            <g transform={`translate(${g.payoutX - 82} ${Math.min(H - 18, ny + 14)})`}>
              <rect width={82} height={17} rx={3} className="fill-amber" />
              <text x={41} y={12} textAnchor="middle" className="fill-deep text-[11px] font-semibold">
                +{sol(pay[0] ?? 0)} SOL
              </text>
            </g>
          )}
        </svg>
        <div className="mt-1 flex justify-between font-mono text-[11px] text-ink-3">
          <span>{left}</span>
          <span>{mid}</span>
          <span className="text-amber">0:00</span>
        </div>
      </div>

      <div className="mt-3 border-t border-line px-4 py-3">
        <div className="flex items-baseline justify-between gap-4 font-mono text-[11px] text-ink-3">
          <span>{needs != null ? `In line, from a pot of ${sol(needs)} SOL` : first ? 'Paid at 0:00 if the price stays here' : 'If the price stays here'}</span>
          <span className="shrink-0">
            pot <span className="text-ink tabular">{sol(m.pot)}</span> {needs != null ? `of ${sol(needs)} ` : ''}SOL
          </span>
        </div>
        <ol className="mt-2 grid gap-1.5 font-mono text-xs">
          {line.length === 0 && <li className="text-ink-3">Nobody qualifies yet. The pot would roll over.{next && next.away >= 0.05 && ` ${shortAddress(next.wallet)} gets in line if the price dips ${depth(next.away)}.`}</li>}
          {line.map((r, i) => (
            <li key={r.holder.wallet} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto_auto] items-baseline gap-3">
              <span className="text-ink-3">{i + 1}</span>
              <span className={i === 0 ? 'truncate text-ink' : 'truncate text-ink-2'}>
                {shortAddress(r.holder.wallet)}
                {capped[i] && <span className="ml-2 text-[11px] text-amber">capped</span>}
              </span>
              <span className="text-red tabular">{pct(r.verdict.drawdownPct)}</span>
              <span className={`w-[5.5rem] text-right tabular ${needs != null ? 'text-ink-2' : GOT}`}>{needs != null ? `${sol(pay[i] ?? 0)} SOL` : got(pay[i] ?? 0)}</span>
            </li>
          ))}
        </ol>
        {capped.some(Boolean) && <p className="mt-2 font-mono text-[11px] text-ink-3">Ranked by % down. Nobody is paid more than it is down in SOL, so a smaller bag can get less than the place below it.</p>}
      </div>

      <Link href={`/t/${FEATURED_SLUG}`} className="block border-t border-line px-4 py-2.5 text-sm text-ink-2 hover:bg-haze/40 hover:text-ink">
        Open the ${listing.token.ticker} board →
      </Link>
    </section>
  )
}
