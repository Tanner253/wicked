'use client'

import { useEffect, useState } from 'react'
import type { MarketView } from '@/data/view'
import { judge } from '@/engine/rules'
import type { WalletAnswer } from '@/live/snapshot'
import { compact, pct, sol } from '@/lib/format'
import { Checklist, StatusChip } from './Checklist'

/** A full Solana address, as far as the browser needs to know. The server decides. */
export const LOOKS_LIKE_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

/**
 * One wallet the board doesn't list (it carries the deepest holders only),
 * asked for by address. Mount it with `key={address}`.
 */
export function WalletLookup({ address, market }: { address: string; market: MarketView }) {
  const [answer, setAnswer] = useState<WalletAnswer | 'error' | null>(null)

  useEffect(() => {
    const stop = new AbortController()
    // Wait out typing: a pasted address is asked for once.
    const timer = setTimeout(() => {
      fetch(`/api/live/wallet/${address}`, { signal: stop.signal })
        .then(r => (r.ok ? (r.json() as Promise<WalletAnswer>) : Promise.reject(new Error(String(r.status)))))
        .then(setAnswer)
        .catch(() => !stop.signal.aborted && setAnswer('error'))
    }, 250)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [address])

  if (answer === null) return <p className="px-2 py-6 text-sm text-ink-3">Looking that wallet up…</p>
  if (answer === 'error') return <p className="px-2 py-6 text-sm text-amber">The lookup didn&rsquo;t work. Check the address, or try again in a moment.</p>

  const { holder, place, excluded, program } = answer
  if (program) return <p className="px-2 py-6 text-sm text-ink-3">That address belongs to a program, such as a multisig or a trading bot’s vault, so it can’t be in line.</p>
  if (!holder) return <p className="px-2 py-6 text-sm text-ink-3">That wallet has no trades or transfers in this token.</p>
  const verdict = judge(holder, { price: market.closePrice ?? market.price, pot: market.pot, now: market.now, round: market.round }, market.rules)
  return (
    <div className="rise-in px-2 py-5">
      <p className="font-mono text-[11px] break-all text-ink-3">{address}</p>
      {excluded ? (
        <p className="mt-3 max-w-xl text-sm text-ink-2">This wallet is never paid, whatever it holds: it belongs to the token&rsquo;s creator, its team or Wicked.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 font-mono text-sm">
            <StatusChip verdict={verdict} place={place} winners={market.rules.shares.length} />
            {place != null && <span className="text-ink-2">#{place} in line</span>}
            <span className="text-ink-3">
              holds <span className="text-ink-2">{compact(holder.balance)}</span>
            </span>
            <span className="text-ink-3">
              vs counted avg <span className={(verdict.drawdownPct ?? 0) < 0 ? 'text-red' : 'text-ink-2'}>{pct(verdict.drawdownPct)}</span>
            </span>
            {verdict.countedLossSol > 0 && (
              <span className="text-ink-3">
                down <span className="text-ink-2">{sol(verdict.countedLossSol)} SOL</span>
              </span>
            )}
          </div>
          <div className="mt-4">
            <Checklist verdict={verdict} columns={2} />
          </div>
        </>
      )}
    </div>
  )
}
