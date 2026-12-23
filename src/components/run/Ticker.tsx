'use client'

import { Sparkline } from '@/components/market/Sparkline'
import { useMoney } from '@/components/site/Money'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { marketCap, settledRounds } from '@/data/view'
import { clock, pct } from '@/lib/format'
import { potFill } from '@/lib/pot-fill'
import { paysOrEnds } from '@/lib/why'

const HOUR = 60 * 60_000
/** How long the round that just ended is talked about. */
const NEWS_MS = 14_000

/**
 * The real market along the top of the game, for whoever plays while they
 * wait. The same numbers as in the page's header, and nothing in the game
 * reads or changes them.
 */
export function Ticker({ ref }: { ref: React.Ref<HTMLDivElement> }) {
  const listing = useListing(FEATURED_SLUG)
  const money = useMoney()
  const m = listing?.market
  if (!m) return <div ref={ref} className="run-ticker" />
  const hour = m.prices.filter(p => p.at >= m.now - HOUR)
  const change = hour.length > 1 && hour[0].price > 0 ? (m.price / hour[0].price - 1) * 100 : null
  const checking = m.round > 1 && settledRounds(m) < m.round - 1
  const last = m.results[0]
  const news = last && last.winners.length > 0 && m.now - last.at < NEWS_MS ? last : null
  const late = m.displayMsLeft <= 60_000
  const fill = potFill(m)
  return (
    <div ref={ref} className="run-ticker" role="group" aria-label="The live market. It has nothing to do with your score.">
      <p>
        <b>${listing.token.ticker}</b>
        <Sparkline prices={hour} points={90} className="run-line" />
        <span>{money.fmt(marketCap(m))}</span>
        {change !== null && <span className={`run-wide ${change < 0 ? 'text-red-text' : 'text-accent-text'}`}>{pct(change)} in 1h</span>}
      </p>
      {news ? (
        <p className="run-news">
          Round {news.round} paid {money.fmt(news.winners.reduce((sum, w) => sum + w.sol, 0))}
        </p>
      ) : (
        <>
          <p className="run-pot" title={fill && !fill.full ? `It pays once it holds ${money.fmt(fill.needs)}` : undefined}>
            <i>Pot</i>
            <b>{money.fmt(m.pot)}</b>
            {fill && !fill.full && (
              <span className="run-fill" role="img" aria-label={`${Math.floor(fill.share * 100)}% of what it needs before it pays`}>
                <i style={{ transform: `scaleX(${fill.share})` }} />
              </span>
            )}
          </p>
          <p>
            <i>{checking ? `Round ${m.round - 1}` : paysOrEnds(m) === 'pays' ? 'Pays in' : 'Ends in'}</i>
            <b className={checking || !late ? 'text-amber' : 'text-red-text'}>{checking ? 'checking' : clock(m.displayMsLeft)}</b>
          </p>
        </>
      )}
    </div>
  )
}
