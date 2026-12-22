'use client'

import { CurrencySwitch, useMoney } from '@/components/site/Money'
import { useListings } from '@/data/hooks'
import { burnTally } from '@/lib/burn'
import { compact } from '@/lib/format'
import { LIVE_TOKEN } from '@/live/public'

/** What the live coin has done so far. Live mode only: the demo has nothing on-chain to report. */
export function BurnTotals() {
  const listings = useListings()
  const m = useMoney()
  const sum = (of: 'feesSol' | 'burnSpentSol' | 'burnOwedSol' | 'paidOutSol') => (listings ? listings.reduce((s, l) => s + l.market[of], 0) : null)
  const amount = (n: number | null) => (n == null ? '–' : m.fmt(n))
  const burned = listings && burnTally(listings.map(l => l.market), false, listings.find(l => l.token.slug === LIVE_TOKEN?.slug)?.market).tokens
  const items: [string, string][] = [
    ['Fees received', amount(sum('feesSol'))],
    ['Paid to holders', amount(sum('paidOutSol'))],
    ['Spent buying $WICK', amount(sum('burnSpentSol'))],
    ['$WICK bought and burned', !listings ? '–' : compact(listings.reduce((s, l) => s + l.market.burnedTokens, 0))],
    ['$WICK burned in all, by anyone', burned == null ? '–' : compact(burned)],
    ['Set aside for the next buyback', amount(sum('burnOwedSol'))],
  ]
  return (
    <section aria-label="So far" className="mt-10 border-y border-line py-6">
      <div className="flex items-center justify-between gap-4">
        <p className="font-mono text-[11px] tracking-wider text-accent-text uppercase">So far, live</p>
        <CurrencySwitch />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-6">
        {items.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-ink-3">{label}</dt>
            <dd className="display mt-1 text-3xl font-semibold tabular">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
