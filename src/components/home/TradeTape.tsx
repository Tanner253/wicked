'use client'

import Link from 'next/link'
import { BAGHOLDER } from '@/components/site/Bagholder'
import { useMoney } from '@/components/site/Money'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { ago } from '@/lib/format'
import { candleHeight, labelledTrades } from '@/lib/tape'
import './trade-tape.css'

const FEWEST = 5

/** The latest trades as candles, buys up and sales down, with the bagholder standing on the newest. */
export function TradeTape() {
  const market = useListing(FEATURED_SLUG)?.market
  const money = useMoney()
  const trades = market?.trades ?? []
  if (market && trades.length < FEWEST) return null
  const [newest] = trades
  const buys = trades.filter(t => t.side === 'buy').length
  const labels = labelledTrades(trades, 7, 5)
  return (
    <section className="border-t border-line py-8">
      <Link href={`/t/${FEATURED_SLUG}`} className="block" aria-label={market ? `The last ${trades.length} trades: ${buys} buys and ${trades.length - buys} sales. See the live chart.` : 'See the live chart'}>
        <span className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <span className="text-ink-2">
            <span className="display mr-2 text-2xl font-semibold whitespace-nowrap text-ink max-sm:block">Every trade feeds the pot.</span>
            <span className="text-sm whitespace-nowrap">The latest, as they happen.</span>
          </span>
          {newest && market && (
            <span className="font-mono text-xs whitespace-nowrap text-ink-3">
              <span className={newest.side === 'buy' ? 'text-mint' : 'text-red-text'}>
                {newest.side === 'buy' ? 'bought' : 'sold'} {money.fmt(newest.sol)}
              </span>{' '}
              {ago(market.now - newest.at)}
            </span>
          )}
        </span>
        <span className="tape mt-3 block" aria-hidden>
          <span className="tape-lane">
            {trades.map((t, i) => (
              <span key={t.id} className="tape-slot" style={{ '--i': i } as React.CSSProperties}>
                <span className={`tape-candle ${t.side}`} style={{ height: candleHeight(t.sol) }} />
                {labels.has(i) && (
                  <span className={`tape-label font-mono text-[11px] ${t.side === 'buy' ? 'text-mint' : 'text-red-text'}`} style={t.side === 'buy' ? { bottom: 78 + candleHeight(t.sol) } : { top: 90 + candleHeight(t.sol) }}>
                    {money.fmt(t.sol)}
                  </span>
                )}
              </span>
            ))}
            {newest && (
              <span className="tape-slot" style={{ '--i': 0 } as React.CSSProperties}>
                <span className="tape-man" style={{ transform: `translateY(${newest.side === 'buy' ? -candleHeight(newest.sol) : 0}px)` }}>
                  <svg key={newest.id} viewBox="0 0 90 182" width={17} height={34}>
                    <path d={BAGHOLDER} className="fill-ink" />
                  </svg>
                </span>
              </span>
            )}
          </span>
        </span>
      </Link>
    </section>
  )
}
