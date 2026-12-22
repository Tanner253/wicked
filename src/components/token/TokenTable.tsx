'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Sparkline } from '@/components/market/Sparkline'
import { CoinArt } from '@/components/site/CoinArt'
import type { Listing } from '@/data/demo-universe'
import { useListings } from '@/data/hooks'
import { TOKEN_SUPPLY } from '@/demo/tokens'
import { rulesSummary } from '@/engine/listing'
import { winners } from '@/engine/ranking'
import { clock, pct, sol } from '@/lib/format'

type Sort = 'soonest' | 'pot' | 'paid' | 'mcap'

const SORTS: { id: Sort; label: string; by: (l: Listing) => number }[] = [
  { id: 'soonest', label: 'Paying soonest', by: l => l.market.msLeft },
  { id: 'pot', label: 'Biggest pot', by: l => -l.market.pot },
  { id: 'paid', label: 'Most paid out', by: l => -l.market.paidOutSol },
  { id: 'mcap', label: 'Market cap', by: l => -l.market.price },
]

/** Every listing, live: when it pays, how much, and how deep first place is. */
export function TokenTable() {
  const listings = useListings()
  const [sort, setSort] = useState<Sort>('soonest')
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const by = SORTS.find(s => s.id === sort)!.by
  const rows = listings
    ?.filter(l => !q || l.token.name.toLowerCase().includes(q) || l.token.ticker.toLowerCase().includes(q))
    .sort((a, b) => by(a) - by(b))

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Sort tokens" className="grid grid-cols-2 rounded-lg border border-line p-0.5 text-xs sm:flex sm:flex-wrap">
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
        <label>
          <span className="sr-only">Search tokens</span>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search name or ticker"
            className="w-56 rounded-lg border border-line bg-transparent px-3 py-2.5 text-base placeholder:text-ink-3 sm:py-1.5 sm:text-sm focus:border-accent-text focus:outline-none"
          />
        </label>
      </div>

      <div className="mt-6 border-t border-line">
        <div className="hidden grid-cols-[minmax(0,1.6fr)_7rem_7rem_7rem_9rem_6rem] gap-4 px-2 py-2 font-mono text-[11px] tracking-wider text-ink-3 uppercase lg:grid">
          <span>Token</span>
          <span className="text-right">Pays in</span>
          <span className="text-right">Pot</span>
          <span className="text-right">Market cap</span>
          <span className="text-right">First in line</span>
          <span className="text-right">1h</span>
        </div>
        {!rows ? (
          <div className="h-80 animate-pulse bg-deep/60" />
        ) : (
          <ul className="divide-y divide-line">
            {rows.map(l => (
              <li key={l.token.slug}>
                <Row listing={l} />
              </li>
            ))}
          </ul>
        )}
        {rows?.length === 0 && <p className="px-2 py-8 text-sm text-ink-3">No tokens match “{query}”.</p>}
      </div>
    </div>
  )
}

function Row({ listing }: { listing: Listing }) {
  const { token, market } = listing
  const lead = winners(market.ranked(), market.rules)[0]
  return (
    <Link
      href={`/t/${token.slug}`}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-2 py-4 hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-accent lg:grid-cols-[minmax(0,1.6fr)_7rem_7rem_7rem_9rem_6rem]"
    >
      <span className="flex min-w-0 items-center gap-3">
        <CoinArt ticker={token.ticker} hue={token.hue} size={40} />
        <span className="min-w-0">
          <span className="block truncate font-semibold">
            {token.name} <span className="font-mono text-xs font-normal text-ink-3">${token.ticker}</span>
          </span>
          <span className="block truncate text-sm text-ink-3">{token.tagline}</span>
          <span className="mt-0.5 block font-mono text-[11px] text-accent-text">{rulesSummary(market.rules)}</span>
        </span>
      </span>
      <span className="text-right font-mono">
        <span className="block text-lg tabular">{clock(market.displayMsLeft)}</span>
        <span className="block text-[11px] text-ink-3 lg:hidden">pot {sol(market.pot)} SOL</span>
        <span className="block text-[11px] text-ink-3 lg:hidden">{lead ? `#1 ${pct(lead.verdict.drawdownPct)}` : 'nobody in line'}</span>
      </span>
      <span className="hidden text-right font-mono tabular lg:block">{sol(market.pot)} SOL</span>
      <span className="hidden text-right font-mono text-ink-2 tabular lg:block">{sol(market.price * TOKEN_SUPPLY, 1)} SOL</span>
      <span className="hidden text-right font-mono lg:block">
        {lead ? <span className="text-red">{pct(lead.verdict.drawdownPct)}</span> : <span className="text-ink-3">nobody yet</span>}
      </span>
      <span className="hidden justify-end lg:flex">
        <Sparkline prices={market.prices} points={240} className="h-8 w-20" />
      </span>
    </Link>
  )
}
