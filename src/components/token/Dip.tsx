'use client'

import { useState, type CSSProperties } from 'react'
import { useMoney } from '@/components/site/Money'
import { marketCap, type MarketView } from '@/data/view'
import { whatIf } from '@/lib/what-if'
import { PRACTICE_RUN } from '@/live/public'
import './dip.css'

/** How far it can be dragged, in %. */
const MOST = 80

/** Drag the price down and see who 0:00 would pay, from the pot as it is now. */
export function Dip({ market, me }: { market: MarketView; me: string | null }) {
  const money = useMoney()
  const [down, setDown] = useState(25)
  const w = whatIf(market, down)
  if (!w) return null
  const paid = w.pays.reduce((s, p) => s + p.sol, 0)
  const mine = w.pays.find(p => p.wallet === me)
  const n = w.pays.length
  const holders = `${n} ${n === 1 ? 'holder' : 'holders'}`
  const would = n === 0 ? 'Nobody would be in line, so the pot would roll over.' : `${holders} would ${n === 1 ? 'get' : 'split'} ${money.fmt(paid)}.`
  return (
    <section aria-labelledby="dip-heading">
      <h2 id="dip-heading" className="display text-xl font-semibold">
        What if it dips?
      </h2>
      <p className="mt-2 flex items-baseline justify-between gap-3">
        <span className="display text-4xl font-semibold text-red-text tabular">{down === 0 ? '0%' : `−${down}%`}</span>
        <span className="text-right font-mono text-sm text-ink-3 tabular">market cap {money.fmt(marketCap(market, w.price))}</span>
      </p>
      <div className="dip mt-3" style={{ '--at': `${(down / MOST) * 100}%` } as CSSProperties}>
        <span className="dip-lane" aria-hidden>
          <span className="dip-rope" />
          <span className="dip-stick" />
          {w.joins.filter(at => at <= MOST).map((at, i) => (
            <span key={i} className={`dip-in ${at <= down ? '' : 'out'}`} style={{ left: `${(at / MOST) * 100}%` }} />
          ))}
          <span className="dip-flame" />
        </span>
        <input type="range" min={0} max={MOST} step={1} value={down} onChange={e => setDown(+e.target.value)} aria-label="How far the price drops" aria-valuetext={`${down}% lower. ${would}`} />
      </div>
      <p className="mt-3 font-semibold">
        {would}
        {mine && (
          <span className="text-mint">
            {' '}
            You&rsquo;d be #{mine.place}: {money.fmt(mine.sol)}.
          </span>
        )}
      </p>
      {n > 0 && (
        <span className="dip-pay mt-2" aria-hidden>
          {w.pays.map(p => (
            <i key={p.wallet} className={p.wallet === me ? 'you' : undefined} style={{ width: `${(p.sol / w.pot) * 100}%` }} />
          ))}
          <i className="kept" style={{ flexGrow: 1 }} />
        </span>
      )}
      <p className="mt-2 text-sm text-ink-3">
        {w.full ? `From the ${money.fmt(w.pot)} in the pot now` : `From a pot of ${money.fmt(w.pot)}, the smallest that pays`}, if the last {market.rules.closeWindowMinutes} minutes average that price and nobody trades.
        {n > 0 && ' Nobody gets more than they’re down.'} {w.joins.length > 0 && 'Each green mark is a wallet that joins the line.'}
        {PRACTICE_RUN && ' Practice: nothing is sent.'}
      </p>
    </section>
  )
}
