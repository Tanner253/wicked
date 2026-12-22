'use client'

import Link from 'next/link'
import { useMoney } from '@/components/site/Money'
import { WhyNobody } from '@/components/token/WhyNobody'
import { useListing } from '@/data/hooks'
import { FEATURED_SLUG } from '@/data/tokens'
import { settledRounds, type MarketView } from '@/data/view'
import { clock } from '@/lib/format'
import { nobodyPaidYet, qualifying } from '@/lib/why'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'

const HEAD = 'font-mono text-[11px] tracking-wider text-ink-3 uppercase'

/** On the homepage until the first payout: why the rounds so far paid nobody, and what became of their pots. */
export function NotPaidYet() {
  const m = useListing(FEATURED_SLUG)?.market
  if (!IS_LIVE || PRACTICE_RUN || !m || !nobodyPaidYet(m)) return null
  const done = settledRounds(m)
  const inLine = qualifying(m)
  return (
    <section aria-labelledby="not-paid-heading" className="grid grid-cols-1 gap-10 border-t border-line py-14 lg:grid-cols-[1fr_1.6fr]">
      <div>
        <h2 id="not-paid-heading" className="display text-3xl font-semibold sm:text-4xl">
          {done === 1 ? 'One round in' : `${done} rounds in`}. Why has nobody been paid?
        </h2>
        <p className="mt-4 max-w-sm text-ink-2">
          The pot only pays holders who are down. At 0:00 you must have held for {m.rules.minHoldMinutes} minutes, never sold or sent, and be down at least {m.rules.minLossSol} SOL.
        </p>
        <p className="mt-3 max-w-sm text-ink-2">Nobody met every rule when {done === 1 ? 'that round' : 'those rounds'} ended, so the whole pot carried over. It keeps growing until somebody does.</p>
        <Link href={`/t/${FEATURED_SLUG}#qualify`} className="mt-2 inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
          Check if you qualify →
        </Link>
      </div>
      <div className="grid content-start gap-9">
        <CarriedPots market={m} />
        <div>
          <h3 className={HEAD}>{inLine > 0 ? 'In line if the price stays here, and who isn’t' : 'Why nobody is in line right now'}</h3>
          {inLine > 0 && <InLineNow market={m} className="mt-3" />}
          <WhyNobody market={m} className="mt-3" />
        </div>
      </div>
    </section>
  )
}

export function InLineNow({ market, className = '' }: { market: MarketView; className?: string }) {
  const n = qualifying(market)
  if (n === 0) return null
  return (
    <p className={`max-w-xl font-semibold text-mint ${className}`}>
      If the price stays here, {n === 1 ? '1 wallet qualifies' : `${n} wallets qualify`} at 0:00 and round {market.round} pays.
    </p>
  )
}

/** The pot at the end of each round that paid nobody, and what it has grown to since. */
export function CarriedPots({ market, className = '' }: { market: MarketView; className?: string }) {
  const money = useMoney()
  const rounds = market.results.slice(0, 5).reverse()
  // The round that just ended keeps the pot until it is known who gets paid.
  const checking = settledRounds(market) < market.round - 1
  const most = Math.max(market.pot, ...rounds.map(r => r.potBefore)) || 1
  const row = 'grid grid-cols-[4.75rem_minmax(0,1fr)_7.5rem] items-center gap-3 font-mono text-xs sm:grid-cols-[6rem_minmax(0,1fr)_11rem]'
  return (
    <div className={className}>
      <h3 className={HEAD}>Where each round’s pot went</h3>
      <ol className="mt-3 grid gap-2.5">
        {rounds.map(r => (
          <li key={r.round} className={row}>
            <span className="text-ink-2">Round {r.round}</span>
            <span className="h-4 bg-ink/25" style={{ width: `${Math.max(1, (r.potBefore / most) * 100)}%` }} />
            <span className="text-right text-ink-3">
              <span className="text-ink-2 tabular">{money.fmt(r.potBefore)}</span>
              <span className="hidden sm:inline"> carried over</span>
              <span className="sm:hidden"> kept</span>
            </span>
          </li>
        ))}
        <li className={row}>
          <span className="text-amber">Round {checking ? market.round - 1 : market.round}</span>
          <span className="h-4 bg-amber" style={{ width: `${Math.max(1, (market.pot / most) * 100)}%` }} />
          <span className="text-right text-ink-3">
            <span className="text-amber tabular">{money.fmt(market.pot)}</span>
            {checking ? (
              ' checking…'
            ) : (
              <>
                {' '}
                in <span className="tabular">{clock(market.displayMsLeft)}</span>
              </>
            )}
          </span>
        </li>
      </ol>
    </div>
  )
}
