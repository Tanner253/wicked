'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { PlatformStats } from '@/components/home/LiveSections'
import { CarriedPots, InLineNow } from '@/components/home/NotPaidYet'
import { CoinArt } from '@/components/site/CoinArt'
import { CurrencySwitch, useMoney } from '@/components/site/Money'
import { useListings } from '@/data/hooks'
import { Who } from './Who'
import { WhyNobody } from './WhyNobody'
import { FEATURED_SLUG } from '@/data/tokens'
import { paidRounds, usePaidBefore } from '@/data/paid-rounds'
import { onlyLast, settledRounds } from '@/data/view'
import type { DemoToken } from '@/demo/tokens'
import { ago, pct } from '@/lib/format'
import { GOT, PLUS } from '@/lib/got'
import { nobodyPaidYet } from '@/lib/why'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'

interface Paid {
  wallet: string
  token: DemoToken
  round: number
  sol: number
  tokens: number
  drawdownPct: number
  place: number
  age: number
}

/** Hall of fame across every listing: the biggest single blasts and the most-paid wallets. */
export function Winners() {
  const listings = useListings()
  const before = usePaidBefore()
  const m = useMoney()
  if (!listings) return <div className="h-[600px] animate-pulse rounded-2xl bg-deep/60" />

  const all: Paid[] = listings.flatMap(({ token, market }) =>
    paidRounds(market, token.slug === FEATURED_SLUG ? before : null).flatMap(r => r.winners.map(w => ({ ...w, token, round: r.round, age: market.now - r.at }))),
  )
  const biggest = [...all].sort((a, b) => b.sol - a.sol).slice(0, 10)
  const deepest = [...all].sort((a, b) => a.drawdownPct - b.drawdownPct).slice(0, 10)

  const most = listings
    .flatMap(({ token, market }) => {
      // Live, the server adds up every round there was. The rounds sent are only the latest.
      if (market.topPaid && !PRACTICE_RUN) return market.topPaid.map(p => ({ wallet: p.wallet, token, sol: p.sol, sub: `last paid in round ${p.round}` }))
      const byWallet = new Map<string, { sol: number; wins: number }>()
      for (const w of market.results.flatMap(r => r.winners)) {
        const row = byWallet.get(w.wallet) ?? { sol: 0, wins: 0 }
        byWallet.set(w.wallet, { sol: row.sol + w.sol, wins: row.wins + 1 })
      }
      return [...byWallet].map(([wallet, { sol, wins }]) => ({ wallet, token, sol, sub: `${wins} ${wins === 1 ? 'win' : 'wins'} on $${token.ticker}` }))
    })
    .sort((a, b) => b.sol - a.sol)
    .slice(0, 10)

  const own = listings.find(l => l.token.slug === FEATURED_SLUG)?.market
  const rules = own?.rules
  const paidEver = listings.some(l => l.market.paidOutSol > 0)
  // Live, every payout there was. A practice run knows only the latest rounds.
  const last = own && (!IS_LIVE || PRACTICE_RUN) ? onlyLast(own) : 0
  const span = last > 0 ? `, last ${last} rounds` : before?.all === false || listings.some(l => l.token.slug !== FEATURED_SLUG && settledRounds(l.market) > l.market.results.length) ? ', lately' : ''

  return (
    <div className="grid gap-16">
      <div>
        <CurrencySwitch className="mb-6 justify-end" />
        <PlatformStats />
      </div>
      {paidEver && IS_LIVE && !before && <div className="h-96 animate-pulse rounded-2xl bg-deep/60" />}
      {!paidEver && all.length === 0 && (
        <div className="grid gap-10 border-y border-line py-10 md:grid-cols-2">
          <div>
            <h2 className="display text-2xl font-semibold sm:text-3xl">Why nobody has been paid yet</h2>
            <p className="mt-3 max-w-xl text-ink-2">
              Nothing is lost: {m.fmt(listings.reduce((sum, l) => sum + l.market.pot, 0))} is waiting in the pot. A round pays when a holder meets every rule at 0:00. If nobody does, the whole pot
              rolls over and keeps growing.
            </p>
            {rules && (
              <p className="mt-3 max-w-xl text-ink-2">
                To be paid you must have bought, held for {rules.minHoldMinutes} minutes, never sold or sent tokens away, and be down at least {rules.minLossSol} SOL when the round ends.
              </p>
            )}
            {own && <InLineNow market={own} className="mt-3" />}
            <Link href={`/t/${FEATURED_SLUG}#qualify`} className="mt-5 inline-block font-semibold text-accent-text hover:underline">
              See if you qualify →
            </Link>
          </div>
          {own && (
            <div className="grid content-start gap-9">
              {nobodyPaidYet(own) && <CarriedPots market={own} />}
              <div>
                <h3 className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">Every wallet that isn’t in line right now</h3>
                <WhyNobody market={own} className="mt-3" />
              </div>
            </div>
          )}
        </div>
      )}
      <div className={all.length && (before || !IS_LIVE) ? 'grid gap-12 lg:grid-cols-3' : 'hidden'}>
        <Board title={`Biggest payouts${span}`} rows={biggest.map(p => ({ key: `${p.token.slug}-${p.round}-${p.wallet}`, p, value: PLUS + m.fmt(p.sol), sub: `round ${p.round} · ${ago(p.age)}` }))} />
        <Board title={`${PRACTICE_RUN ? 'Deepest when picked' : 'Deepest when paid'}${span}`} rows={deepest.map(p => ({ key: `${p.token.slug}-${p.round}-${p.wallet}`, p, value: pct(p.drawdownPct), sub: `${PRACTICE_RUN ? 'would get' : 'got'} ${m.fmt(p.sol)} · round ${p.round}`, red: true }))} />
        <section aria-labelledby="most-heading">
          <h2 id="most-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
            {PRACTICE_RUN ? 'Wallets it would have paid most' : 'Most paid wallets'}
          </h2>
          <ol className="mt-3 divide-y divide-line border-y border-line">
            {most.map((w, i) => (
              <li key={w.wallet}>
                <Row href={IS_LIVE && !PRACTICE_RUN ? `/t/${w.token.slug}/paid/${w.wallet}` : null}>
                <span className="w-5 font-mono text-xs text-ink-3">{i + 1}</span>
                <CoinArt token={w.token} size={24} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-mono text-sm text-ink-2"><Who wallet={w.wallet} /></span>
                  <span className="block font-mono text-[11px] text-ink-3">{w.sub}</span>
                </span>
                <span className={`font-mono text-sm tabular ${GOT}`}>{PLUS + m.fmt(w.sol)}</span>
                </Row>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  )
}

/** The demo's wallets are made up: they have no page of their own. */
function Row({ href, children }: { href: string | null; children: ReactNode }) {
  const look = 'flex items-center gap-3 py-2.5'
  return href ? (
    <Link prefetch={false} href={href} className={`${look} hover:bg-ink/[0.03]`}>
      {children}
    </Link>
  ) : (
    <div className={look}>{children}</div>
  )
}

function Board({ title, rows }: { title: string; rows: { key: string; p: Paid; value: string; sub: string; red?: boolean }[] }) {
  return (
    <section>
      <h2 className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">{title}</h2>
      <ol className="mt-3 divide-y divide-line border-y border-line">
        {rows.map(({ key, p, value, sub, red }, i) => (
          <li key={key}>
            <Link prefetch={false} href={`/t/${p.token.slug}/payouts/${p.round}`} className="flex items-center gap-3 py-2.5 hover:bg-ink/[0.03]">
              <span className="w-5 font-mono text-xs text-ink-3">{i + 1}</span>
              <CoinArt token={p.token} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-sm text-ink-2">
                  <Who wallet={p.wallet} /> <span className="text-ink-3">${p.token.ticker}</span>
                </span>
                <span className="block font-mono text-[11px] text-ink-3">{sub}</span>
              </span>
              <span className={`font-mono text-sm tabular ${red ? 'text-red' : GOT}`}>{value}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  )
}
