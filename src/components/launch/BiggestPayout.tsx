'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useMoney } from '@/components/site/Money'
import { useListing } from '@/data/hooks'
import { paidRounds, usePaidBefore } from '@/data/paid-rounds'
import { FEATURED_SLUG } from '@/data/tokens'
import type { RoundResult } from '@/data/view'
import { ago, depth, shortAddress } from '@/lib/format'
import { solscanTx } from '@/live/public'
import './biggest-payout.css'

const sent = (r: RoundResult) => r.winners.reduce((s, w) => s + w.sol, 0)

/** The biggest payout there was, printed as a receipt: what a listing does, shown with money that really went out. */
export function BiggestPayout({ ticker }: { ticker: string }) {
  const m = useListing(FEATURED_SLUG)?.market
  const before = usePaidBefore()
  const money = useMoney()
  const slot = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  // On a phone it is further down: it prints when somebody gets there.
  useEffect(() => {
    if (!slot.current) return
    const look = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      setSeen(true)
      look.disconnect()
    })
    look.observe(slot.current)
    return () => look.disconnect()
  }, [])
  // Not before the older rounds are in: a smaller one would be printed first, and then replaced.
  const best = m && before ? paidRounds(m, before).reduce<RoundResult | null>((a, b) => (a && sent(a) >= sent(b) ? a : b), null) : null
  if (m && before && !best) return null
  return (
    <aside aria-label={`The biggest ${ticker} payout so far`} className="lg:min-h-[34rem]">
      <p className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">When it pays, it looks like this</p>
      <div ref={slot} aria-hidden className="slip-slot mt-3" />
      <div className={`slip-out ${seen ? 'on' : ''}`}>
        {m && best && (
          <div key={best.round} className="slip">
            <p className="flex justify-between gap-3">
              <b className="display text-xl font-semibold">Biggest payout so far</b>
              <span className="self-center">{ticker}</span>
            </p>
            <p className="slip-line flex justify-between gap-3 pb-3">
              <span>Round {best.round}</span>
              <span>{ago(Math.max(0, m.now - best.at))}</span>
            </p>
            <ol className="slip-line grid gap-1.5 py-3">
              {best.winners.map(w => (
                <li key={w.wallet} className="grid grid-cols-[1.5rem_1fr_auto_5rem] gap-x-2">
                  <span>{w.place}</span>
                  <span>{shortAddress(w.wallet)}</span>
                  <span>−{depth(w.drawdownPct)}</span>
                  <b className="text-right font-semibold">{money.fmt(w.sol)}</b>
                </li>
              ))}
            </ol>
            <dl className="slip-line grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 py-3">
              <dt>
                <b>To {best.winners.length === 1 ? '1 holder' : `${best.winners.length} holders`}</b>
              </dt>
              <dd className="text-right">
                <b>{money.fmt(sent(best))}</b>
              </dd>
              <dt>Buys and burns $WICK</dt>
              <dd className="text-right">{money.fmt(best.split.burn)}</dd>
              <dt>Runs Wicked</dt>
              <dd className="text-right">{money.fmt(best.split.platform)}</dd>
            </dl>
            <p className="flex flex-wrap justify-between gap-x-4">
              <Link prefetch={false} href={`/t/${FEATURED_SLUG}/payouts/${best.round}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
                How it was worked out
              </Link>
              {best.sig && (
                <a href={solscanTx(best.sig)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">
                  On Solana ↗
                </a>
              )}
            </p>
          </div>
        )}
      </div>
      {m && best && m.paidWallets ? (
        <Link href="/winners" className="mt-2 inline-flex min-h-11 items-center text-sm text-ink-2 hover:text-ink">
          {m.paidWallets} {m.paidWallets === 1 ? 'wallet' : 'wallets'} paid {money.fmt(m.paidOutSol)} so far. See who →
        </Link>
      ) : null}
    </aside>
  )
}
