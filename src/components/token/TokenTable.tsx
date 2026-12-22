'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Sparkline } from '@/components/market/Sparkline'
import { CoinArt } from '@/components/site/CoinArt'
import { CurrencySwitch, useMoney, type MoneyFormat } from '@/components/site/Money'
import type { Listing } from '@/data/demo-universe'
import { useListings } from '@/data/hooks'
import { marketCap, settledRounds } from '@/data/view'
import { rulesSummary } from '@/engine/listing'
import { winners } from '@/engine/ranking'
import { clock, pct } from '@/lib/format'
import { PRACTICE_RUN } from '@/live/public'

type Sort = 'paid' | 'pot' | 'mcap' | 'soonest'

const PAID = PRACTICE_RUN ? 'Would have paid' : 'Paid to holders'
const SORTS: { id: Sort; label: string; by: (l: Listing) => number }[] = [
  { id: 'paid', label: PRACTICE_RUN ? 'Would have paid most' : 'Most paid', by: l => -l.market.paidOutSol },
  { id: 'pot', label: 'Biggest pot', by: l => -l.market.pot },
  { id: 'mcap', label: 'Market cap', by: l => -marketCap(l.market) },
  { id: 'soonest', label: 'Paying soonest', by: l => l.market.msLeft },
]
const COLUMNS = 'lg:grid-cols-[minmax(0,1.5fr)_8rem_9rem_8rem_5rem_7rem_5.5rem]'

/** Every listing: what is in its pot, what it has paid its holders, and when it pays next. */
export function TokenTable() {
  const listings = useListings()
  const m = useMoney()
  const [sort, setSort] = useState<Sort>('paid')
  const [query, setQuery] = useState('')

  const q = query.trim().replace(/^\$/, '').toLowerCase()
  const by = SORTS.find(s => s.id === sort)!.by
  const rows = listings
    ?.filter(l => !q || l.token.name.toLowerCase().includes(q) || l.token.ticker.toLowerCase().includes(q))
    .sort((a, b) => by(a) - by(b))
  const several = (listings?.length ?? 2) > 1

  return (
    <div>
      <Totals listings={listings} m={m} />

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        {several ? (
          <div role="group" aria-label="Sort tokens" className="grid w-full grid-cols-2 rounded-lg border border-line p-0.5 text-sm sm:flex sm:w-auto sm:text-xs">
            {SORTS.map(s => (
              <button
                key={s.id}
                type="button"
                aria-pressed={sort === s.id}
                onClick={() => setSort(s.id)}
                className={`inline-flex min-h-11 items-center justify-center rounded-md px-3 sm:min-h-0 sm:px-2.5 sm:py-1 ${sort === s.id ? 'bg-ink text-abyss' : 'text-ink-2 hover:text-ink'}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        ) : (
          <span />
        )}
        <div className="flex flex-1 items-center justify-between gap-3 sm:flex-none">
          {several && (
            <label className="min-w-0 flex-1">
              <span className="sr-only">Search tokens</span>
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Name or ticker"
                className="w-full min-w-0 rounded-lg border border-line bg-transparent px-3 py-2.5 text-base placeholder:text-ink-3 focus:border-accent-text focus:outline-none sm:w-44 sm:py-1.5 sm:text-sm"
              />
            </label>
          )}
          <CurrencySwitch className="shrink-0" />
        </div>
      </div>

      <div className="mt-4 border-t border-line">
        <div className={`hidden ${COLUMNS} gap-4 px-2 py-2.5 text-sm text-ink-3 lg:grid`}>
          <span>Token</span>
          <span className="text-right">Pot now</span>
          <span className="text-right">{PAID}</span>
          <span className="text-right">Market cap</span>
          <span className="text-right">{PRACTICE_RUN ? 'Ends in' : 'Pays in'}</span>
          <span className="text-right">First in line</span>
          <span className="text-right">1 hour</span>
        </div>
        {!rows ? (
          <div className="h-80 animate-pulse bg-deep/60" />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map(l => (
              <li key={l.token.slug}>
                <Row listing={l} m={m} />
              </li>
            ))}
          </ul>
        )}
        {rows?.length === 0 && <p className="px-2 py-8 text-sm text-ink-3">No tokens match “{query}”.</p>}
      </div>
    </div>
  )
}

function Totals({ listings, m }: { listings: Listing[] | null; m: MoneyFormat }) {
  const sum = (of: (l: Listing) => number) => listings?.reduce((s, l) => s + of(l), 0) ?? null
  const items: [string, number | null][] = [
    [PAID, sum(l => l.market.paidOutSol)],
    [PRACTICE_RUN ? 'In the pretend pot' : 'In the pots now', sum(l => l.market.pot)],
    [PRACTICE_RUN ? 'Would burn $WICK' : 'Burns $WICK', sum(l => l.market.burnSpentSol + l.market.burnOwedSol)],
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
      {items.map(([label, value], i) => (
        <div key={label} className={`border-l border-line pl-4 ${i === 0 ? 'col-span-2 sm:col-span-1' : ''}`}>
          <dt className="text-sm text-ink-3">{label}</dt>
          <dd className={`display mt-0.5 text-3xl font-semibold tabular sm:text-4xl ${i === 0 ? (PRACTICE_RUN ? 'text-amber' : 'text-mint') : ''}`}>{value == null ? '–' : m.fmt(value)}</dd>
          <dd className="font-mono text-xs text-ink-3">{(value != null && m.other(value)) || '\u00a0'}</dd>
        </div>
      ))}
    </dl>
  )
}

function Row({ listing, m }: { listing: Listing; m: MoneyFormat }) {
  const { token, market } = listing
  const lead = winners(market.ranked(), market.rules)[0]
  const cap = marketCap(market)
  const rounds = settledRounds(market)
  const paidTone = market.paidOutSol > 0 ? (PRACTICE_RUN ? 'text-amber' : 'text-mint') : 'text-ink-3'
  return (
    <Link href={`/t/${token.slug}`} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 px-2 py-4 hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-accent ${COLUMNS}`}>
      <span className="flex min-w-0 items-center gap-3">
        <CoinArt token={token} size={44} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {token.name} <span className="font-mono text-xs font-normal text-ink-3">${token.ticker}</span>
          </span>
          <span className="hidden truncate text-sm text-ink-3 sm:block">{token.tagline}</span>
          <span className="mt-0.5 block font-mono text-[11px] text-accent-text">{rulesSummary(market.rules)}</span>
        </span>
      </span>

      {/* Phones: when it pays beside the name, the money underneath. */}
      <span className="text-right font-mono lg:hidden">
        <span className="block text-[11px] text-ink-3">{PRACTICE_RUN ? 'ends in' : 'pays in'}</span>
        <span className="block text-lg text-amber tabular">{clock(market.displayMsLeft)}</span>
      </span>
      <span className="col-span-2 grid grid-cols-3 gap-3 lg:hidden">
        <Small label="Pot now" value={m.fmt(market.pot)} />
        <Small label={PRACTICE_RUN ? 'Would’ve paid' : 'Paid out'} value={m.fmt(market.paidOutSol)} tone={paidTone} />
        <Small label="Market cap" value={m.fmt(cap)} />
      </span>

      <Cell value={m.fmt(market.pot)} note={m.other(market.pot)} />
      <Cell value={m.fmt(market.paidOutSol)} note={`in ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`} tone={paidTone} />
      <Cell value={m.fmt(cap)} note={m.other(cap)} />
      <span className="hidden text-right font-mono text-base text-amber tabular lg:block">{clock(market.displayMsLeft)}</span>
      <span className="hidden text-right font-mono text-base tabular lg:block">
        {lead ? <span className="text-red-text">{pct(lead.verdict.drawdownPct)}</span> : <span className="text-sm text-ink-3">nobody yet</span>}
      </span>
      <span className="hidden justify-end lg:flex">
        <Sparkline prices={lastHour(market.prices)} points={400} className="h-9 w-20" />
      </span>
    </Link>
  )
}

const lastHour = <T extends { at: number }>(prices: readonly T[]): readonly T[] => {
  const from = (prices[prices.length - 1]?.at ?? 0) - 60 * 60_000
  return prices.filter(p => p.at >= from)
}

function Cell({ value, note, tone = '' }: { value: string; note: string | null; tone?: string }) {
  return (
    <span className="hidden text-right font-mono tabular lg:block">
      <span className={`block text-base ${tone}`}>{value}</span>
      <span className="block text-xs text-ink-3">{note ?? '\u00a0'}</span>
    </span>
  )
}

function Small({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return (
    <span className="min-w-0">
      <span className="block truncate text-xs text-ink-3">{label}</span>
      <span className={`block truncate font-mono text-[15px] tabular ${tone}`}>{value}</span>
    </span>
  )
}
