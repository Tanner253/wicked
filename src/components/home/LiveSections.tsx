'use client'

import { paysOrEnds } from '@/lib/why'
import Link from 'next/link'
import { CoinArt } from '@/components/site/CoinArt'
import { Money, useMoney } from '@/components/site/Money'
import { Sparkline } from '@/components/market/Sparkline'
import type { Listing } from '@/data/demo-universe'
import { useListings } from '@/data/hooks'
import { paidRounds, usePaidBefore } from '@/data/paid-rounds'
import { FEATURED_SLUG } from '@/data/tokens'
import { settledRounds } from '@/data/view'
import { rulesSummary } from '@/engine/listing'
import { winners } from '@/engine/ranking'
import { ago, clock, pct, shortAddress } from '@/lib/format'
import { GOT, PLUS } from '@/lib/got'
import { IS_LIVE, LAUNCHED, PRACTICE_RUN } from '@/live/public'

/** Three live listings: the platform token, then whichever pay out soonest. With only one token its own board, just below, says it all. */
export function FeaturedTokens() {
  const listings = useListings()
  if (LAUNCHED && (!listings || listings.length < 2)) return null
  if (!listings) return <div className="mt-14 h-64 animate-pulse rounded-2xl bg-deep/60" />
  const [platform, ...rest] = listings
  // The platform token has its own board just below, so the cards show the next three to pay.
  const picks = rest.length ? [...rest].sort((a, b) => a.market.msLeft - b.market.msLeft).slice(0, 3) : [platform]

  return (
    <>
      <h3 className="mt-14 font-mono text-[11px] tracking-wider text-ink-3 uppercase">Paying out next</h3>
      <ul className={`mt-4 grid divide-y divide-line border-y border-line md:divide-x md:divide-y-0 ${picks.length > 1 ? 'md:grid-cols-3' : ''}`}>
        {picks.map(l => (
          <li key={l.token.slug}>
            <TokenTile listing={l} />
          </li>
        ))}
      </ul>
    </>
  )
}

function TokenTile({ listing }: { listing: Listing }) {
  const { token, market } = listing
  const ranked = market.ranked()
  const lead = winners(ranked, market.rules)[0]
  const progress = 1 - market.displayMsLeft / (market.rules.roundMinutes * 60_000)

  return (
    <Link href={`/t/${token.slug}`} className="group block p-5 hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-accent">
      <div className="flex items-center gap-3">
        <CoinArt token={token} size={40} />
        <div className="min-w-0">
          <p className="truncate font-semibold group-hover:text-white">{token.name}</p>
          <p className="font-mono text-xs text-ink-3">${token.ticker}</p>
          <p className="font-mono text-[11px] text-accent-text">{rulesSummary(market.rules)}</p>
        </div>
        <Sparkline prices={market.prices} className="ml-auto h-8 w-20" />
      </div>
      <div className="mt-5 flex items-end justify-between font-mono">
        <div>
          <p className="text-[11px] tracking-wider text-ink-3 uppercase">Round {market.round} {paysOrEnds(market)} in</p>
          <p className="text-3xl tabular">{clock(market.displayMsLeft)}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] tracking-wider text-ink-3 uppercase">Pot</p>
          <p className="text-xl tabular">
            <Money sol={market.pot} />
          </p>
        </div>
      </div>
      <div className="mt-3 h-0.5 overflow-hidden rounded-full bg-line">
        <div className="h-full bg-accent transition-[width] duration-1000 ease-linear motion-reduce:transition-none" style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="mt-3 text-sm text-ink-3">
        {lead ? (
          <>
            First in line: <span className="font-mono text-ink-2">{shortAddress(lead.holder.wallet)}</span>{' '}
            <span className="font-mono text-red">{pct(lead.verdict.drawdownPct)}</span>
          </>
        ) : (
          'Nobody qualifies yet'
        )}
      </p>
    </Link>
  )
}

/** Platform totals across every listing. */
export function PlatformStats() {
  const listings = useListings()
  const m = useMoney()
  const stats = listings ? totals(listings) : null
  const items: [string, string][] = [
    [PRACTICE_RUN ? 'Would have paid holders' : 'Paid to holders', stats ? m.fmt(stats.paid) : '—'],
    ['Rounds settled', stats ? String(stats.rounds) : '—'],
    [PRACTICE_RUN ? 'Wallets picked' : 'Wallets paid', stats ? String(stats.winners) : '—'],
    ['To burn $WICK', stats ? m.fmt(stats.toBurn) : '—'],
  ]
  return (
    <dl className="grid grid-cols-2 gap-y-6 md:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="border-l border-line pl-4">
          <dt className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">{label}</dt>
          <dd className="display mt-1 text-3xl font-semibold tabular sm:text-5xl">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** How many holders of our own coin never sold, with the way to the list. Nothing while there are too few to say it. */
export function NeverSold() {
  const own = useListings()?.find(l => l.token.platform)
  const n = own?.market.neverSold ?? 0
  if (!own || PRACTICE_RUN || n < 5) return null
  return (
    <Link href={`/t/${own.token.slug}/hands`} className="group mt-12 flex items-center justify-between gap-4 border-y border-line py-5 hover:border-ink-3">
      <span className="display text-2xl leading-tight font-semibold sm:text-4xl">
        <span className="text-mint tabular">{n}</span> of {own.market.holderCount} holders never sold a single ${own.token.ticker}.
      </span>
      <span className="shrink-0 font-mono text-xs text-accent-text group-hover:underline">See them →</span>
    </Link>
  )
}

export function totals(listings: Listing[]) {
  let winners = 0
  let paid = 0
  let rounds = 0
  let toBurn = 0
  for (const { market } of listings) {
    paid += market.paidOutSol
    rounds += settledRounds(market)
    toBurn += market.burnSpentSol + market.burnOwedSol
    winners += market.paidWallets ?? new Set(market.results.flatMap(r => r.winners.map(w => w.wallet))).size
  }
  return { paid, rounds, toBurn, winners }
}

/** The latest payouts on any listing. */
export function RecentPayouts({ limit = 6 }: { limit?: number }) {
  const listings = useListings()
  const before = usePaidBefore()
  // The feed says at once that somebody was paid. Who they were may still be on its way.
  if (!listings || (IS_LIVE && !before && listings.some(l => l.market.paidOutSol > 0))) return <div className="h-72 animate-pulse rounded-2xl bg-deep/60" />

  const rows = listings
    .flatMap(l => paidRounds(l.market, l.token.slug === FEATURED_SLUG ? before : null).map(r => ({ l, r, age: l.market.now - r.at })))
    .sort((a, b) => a.age - b.age)
    .slice(0, limit)

  if (rows.length === 0) return <p className="border-y border-line py-6 text-ink-3">No payout yet. The first one shows up here as soon as it lands.</p>

  return (
    <ol className="divide-y divide-line border-y border-line">
      {rows.map(({ l, r, age }) => (
        <li key={`${l.token.slug}-${r.round}`} className="rise-in">
          <Link prefetch={false} href={`/t/${l.token.slug}/payouts/${r.round}`} className="flex items-center gap-3 py-3 hover:bg-ink/[0.03]">
            <CoinArt token={l.token} size={28} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm">
                <span className="font-semibold">${l.token.ticker}</span> <span className="text-ink-3">round {r.round}</span>
              </span>
              <span className="block font-mono text-[11px] whitespace-nowrap text-ink-3">
                {shortAddress(r.winners[0].wallet)} <span className="text-red">{pct(r.winners[0].drawdownPct)}</span>
                {r.winners.length > 1 && ` + ${r.winners.length - 1} more`}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className={`block font-mono text-sm tabular ${GOT}`}>{PLUS}<Money sol={r.winners.reduce((s, w) => s + w.sol, 0)} /></span>
              <span className="block font-mono text-[11px] text-ink-3">
                {r.winners.length > 1 ? 'total · ' : ''}
                {ago(age)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  )
}
