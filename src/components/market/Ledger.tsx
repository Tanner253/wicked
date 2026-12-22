'use client'

import { useState } from 'react'
import type { MarketView } from '@/data/view'
import type { Ranked } from '@/engine/ranking'
import { IS_LIVE } from '@/live/public'
import { compact, pct, sol } from '@/lib/format'
import { isAddress } from '@/live/address'
import { StatusChip } from './Checklist'
import { nameOf, type NameMode } from './names'
import { WalletLookup } from './WalletLookup'
import { standOfRow, WalletFacts, WalletLinks } from './WalletCard'

type Filter = 'all' | 'qualify' | 'waiting' | 'out'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'qualify', label: 'Qualify' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'out', label: 'Out' },
]

function matches(row: Ranked, filter: Filter): boolean {
  if (filter === 'all') return true
  if (filter === 'qualify') return row.verdict.eligible
  const out = row.holder.sold || row.holder.movedOut || row.holder.bought === 0
  return filter === 'out' ? out : !row.verdict.eligible && !out
}

interface Props {
  market: MarketView
  ranked: Ranked[]
  names?: NameMode
  picked?: string | null
  onPick?: (wallet: string | null) => void
  /** The visitor's own wallet, called "You". */
  me?: string | null
  /** Rows shown before "show all". */
  limit?: number
}

/**
 * Every holder in payout order, with a filter, a search and each wallet's
 * numbers and checklist a tap away. The readable twin of the chart.
 */
export function Ledger({ market, ranked, names = 'address', picked, onPick, me = market.youAddress, limit = 15 }: Props) {
  const [open, setOpen] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [showAll, setShowAll] = useState(false)

  const q = query.trim().toLowerCase()
  const rows = ranked
    .filter(r => r.holder.balance > 0 || r.holder.wallet === me)
    .filter(r => matches(r, filter))
    .filter(r => !q || r.holder.wallet.toLowerCase().includes(q) || nameOf(market, r.holder.wallet, names).name.toLowerCase().includes(q))
  const visible = showAll || q ? rows : rows.slice(0, limit)
  const winners = market.rules.shares.length

  const toggle = (wallet: string) => {
    const next = open === wallet ? null : wallet
    setOpen(next)
    onPick?.(next)
  }

  return (
    <section aria-labelledby="ledger-heading" className="@container">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="ledger-heading" className="display text-2xl font-semibold">
            Holders, in payout order
          </h2>
          <p className="mt-1 text-sm text-ink-3">Furthest below their average buy first. Tap a wallet for its profit or loss and its checklist.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Filter holders" className="flex rounded-lg border border-line p-0.5 text-xs">
            {FILTERS.map(f => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`inline-flex min-h-11 items-center justify-center rounded-md px-3 sm:min-h-0 sm:px-2.5 sm:py-1 ${filter === f.id ? 'bg-ink text-abyss' : 'text-ink-2 hover:text-ink'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <label className="relative">
            <span className="sr-only">Find a wallet</span>
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Find a wallet"
              spellCheck={false}
              className="w-40 rounded-lg border border-line bg-transparent px-3 py-2.5 font-mono text-base text-ink sm:py-1.5 sm:text-xs placeholder:text-ink-3 focus:border-accent-text focus:outline-none"
            />
          </label>
        </div>
      </div>

      <div className="mt-4 border-t border-line">
        <div className="hidden grid-cols-[2.5rem_minmax(0,1fr)_5.5rem_6rem_6rem_9.5rem] gap-3 px-2 py-2 font-mono text-[11px] tracking-wider text-ink-3 uppercase @2xl:grid">
          <span>#</span>
          <span>Wallet</span>
          <span className="text-right">Holds</span>
          <span className="text-right">vs counted avg</span>
          <span className="text-right">Down (SOL)</span>
          <span className="text-right">Status</span>
        </div>
        <ul className="divide-y divide-line">
          {visible.map(row => {
            const named = nameOf(market, row.holder.wallet, names)
            const who = row.holder.wallet === me ? { ...named, name: 'You', isYou: true } : named
            const isOpen = open === row.holder.wallet
            const isPicked = picked === row.holder.wallet
            const dd = row.verdict.drawdownPct ?? 0
            return (
              <li key={row.holder.wallet} className={who.isYou ? 'bg-accent/10' : isPicked ? 'bg-ink/[0.04]' : ''}>
                <button
                  type="button"
                  onClick={() => toggle(row.holder.wallet)}
                  aria-expanded={isOpen}
                  className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2.5 text-left hover:bg-ink/[0.03] focus-visible:outline-2 focus-visible:outline-accent @2xl:grid-cols-[2.5rem_minmax(0,1fr)_5.5rem_6rem_6rem_9.5rem]"
                >
                  <span className={`font-mono text-sm tabular ${row.place != null && row.place <= winners ? 'text-mint' : 'text-ink-3'}`}>
                    {row.place ?? '–'}
                  </span>
                  <span className="min-w-0">
                    <span className={`block truncate text-sm ${who.isYou ? 'font-semibold text-white' : who.isCast ? 'font-medium' : 'font-mono text-ink-2'}`}>{who.name}</span>
                    <span className="block font-mono text-[11px] text-ink-3 @2xl:hidden">
                      <span className={dd < 0 ? 'text-red' : ''}>{pct(row.verdict.drawdownPct)}</span> · {compact(row.holder.balance)}
                    </span>
                  </span>
                  <span className="hidden text-right font-mono text-sm text-ink-2 tabular @2xl:block">{compact(row.holder.balance)}</span>
                  <span className={`hidden text-right font-mono text-sm tabular @2xl:block ${dd < 0 ? 'text-red' : 'text-ink-2'}`}>{pct(row.verdict.drawdownPct)}</span>
                  <span className="hidden text-right font-mono text-sm text-ink-2 tabular @2xl:block">{row.verdict.countedLossSol > 0 ? sol(row.verdict.countedLossSol) : '–'}</span>
                  <span className="text-right">
                    <StatusChip verdict={row.verdict} place={row.place} winners={winners} />
                  </span>
                </button>
                {isOpen && (
                  <div className="rise-in border-t border-line px-2 py-4 @2xl:pl-[3.25rem]">
                    <div className="mb-2 flex flex-wrap items-center gap-x-4">
                      <p className="font-mono text-[11px] break-all text-ink-3">{row.holder.wallet}</p>
                      <WalletLinks address={row.holder.wallet} />
                    </div>
                    <WalletFacts stand={standOfRow(row, market)} market={market} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {visible.length === 0 &&
          (IS_LIVE && isAddress(query.trim()) ? (
            <WalletLookup key={query.trim()} address={query.trim()} market={market} />
          ) : (
            <p className="px-2 py-6 text-sm text-ink-3">
              No wallets match.{IS_LIVE && ' The board lists the deepest holders; paste a full address to look up any other wallet.'}
            </p>
          ))}
      </div>

      {!q && rows.length > limit && (
        <button type="button" onClick={() => setShowAll(v => !v)} className="mt-2 inline-flex min-h-11 items-center px-2 font-mono text-xs text-accent-text hover:underline">
          {showAll ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  )
}
