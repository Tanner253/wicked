'use client'

import Link from 'next/link'
import { useLiveUniverse } from '@/data/hooks'
import { nobodyPaidYet, qualifying } from '@/lib/why'
import { LIVE_TOKEN, PRACTICE_RUN, solscanTx } from '@/live/public'

/**
 * Live mode's strip above the header: the feed's connection, whether payouts
 * are switched on, and a payout on its way out at 0:00.
 */
export function LiveBar() {
  const universe = useLiveUniverse()
  const m = universe?.market
  const state = universe?.state ?? 'connecting'
  const stage = m?.stage

  let dot = 'bg-ink-3'
  let text: React.ReactNode = 'Connecting to the live feed…'
  if (state === 'reconnecting') {
    dot = 'bg-red'
    text = 'Live feed interrupted. Reconnecting…'
  } else if (m && PRACTICE_RUN) {
    dot = 'bg-amber'
    text = (
      <>
        <strong className="font-semibold text-amber">What you&rsquo;re seeing:</strong> a listing, simulated. The ${LIVE_TOKEN?.ticker} trades are real; the pot is pretend, and the winners are who it would have paid.
        {!m.snap.historyDone && <span className="text-ink-3"> Still importing older trades: rounds start once that&rsquo;s done.</span>}
        {m.snap.testPay && (
          <>
            {' '}
            One real test payout went out: {m.snap.testPay.sol} SOL to round {m.snap.testPay.round}&rsquo;s {m.snap.testPay.wallets} {m.snap.testPay.wallets === 1 ? 'winner' : 'winners'}.{' '}
            <a href={solscanTx(m.snap.testPay.sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
              See it on Solscan ↗
            </a>
          </>
        )}
      </>
    )
  } else if (m && m.snap.payouts === 'paused') {
    // Before the stage: with payouts off, a round that ended pays nobody.
    dot = 'bg-amber'
    text = (
      <>
        <strong className="font-semibold text-amber">Practice rounds.</strong> Payouts are off: each round shows who it would pay, sends nothing, and the pot keeps every fee.
        {!m.snap.historyDone && <span className="text-ink-3"> Still importing older trades.</span>}
      </>
    )
  } else if (m && stage) {
    dot = 'bg-amber animate-pulse'
    text = stage.sig ? (
      <>
        Round {stage.round} payout sent, confirming…{' '}
        <a href={solscanTx(stage.sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
          view on Solscan ↗
        </a>
      </>
    ) : (
      <>Round {stage.round} ended. Checking on chain who gets paid…</>
    )
  } else if (m && nobodyPaidYet(m)) {
    const n = qualifying(m)
    dot = 'bg-mint'
    text = (
      <>
        <strong className="font-semibold text-ink">{n > 0 ? `Round ${m.round} could be the first payout:` : 'Why no payout yet?'}</strong>{' '}
        {n > 0 ? `${n} ${n === 1 ? 'wallet qualifies' : 'wallets qualify'} right now, and that has to hold until 0:00.` : 'Nobody met every rule when a round ended, so the whole pot carries over and grows.'}{' '}
        <Link href="/winners" className="whitespace-nowrap text-accent-text hover:underline">
          {n > 0 ? 'Why none yet →' : 'See why →'}
        </Link>
      </>
    )
  } else if (m) {
    dot = 'bg-mint'
    text = (
      <>
        <strong className="font-semibold text-ink">Live on Solana.</strong> Real ${LIVE_TOKEN?.ticker} trades. When a round ends, the pot pays the deepest qualifying holders in SOL, or carries over if nobody qualifies.
        {!m.snap.historyDone && <span className="text-ink-3"> Still importing older trades.</span>}
      </>
    )
  }

  return (
    <div className="border-b border-line bg-deep text-xs" aria-live="polite">
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-1.5 text-ink-2 sm:px-6">
        <span className={`inline-block size-1.5 shrink-0 rounded-full ${dot}`} aria-hidden />
        <p className="min-w-0">{text}</p>
      </div>
    </div>
  )
}
