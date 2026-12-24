'use client'

import Link from 'next/link'
import { useLiveUniverse } from '@/data/hooks'
import { useMoney } from '@/components/site/Money'
import { lastPaidOf, marketCap, settledRounds } from '@/data/view'
import { ago } from '@/lib/format'
import { stillNeeds } from '@/lib/pot-fill'
import { nobodyPaidYet, paysOrEnds, qualifying } from '@/lib/why'
import { LIVE_TOKEN, PRACTICE_RUN, solscanTx } from '@/live/public'

/** A link in one short line, with a finger's worth of room above and below it. */
const TAP = 'relative whitespace-nowrap text-accent-text before:absolute before:-inset-x-2 before:-inset-y-3.5 hover:underline'

/**
 * Live mode's strip above the header: the feed's connection, whether payouts
 * are switched on, and a payout on its way out at 0:00. On another project's
 * page it is about that coin: its payouts have a switch of their own.
 */
export function LiveBar() {
  const universe = useLiveUniverse()?.looking()
  const m = universe?.market
  const state = universe?.state ?? 'connecting'
  const stage = m?.stage
  const money = useMoney()
  const last = m && lastPaidOf(m)
  const slug = universe?.slug
  const ours = slug === LIVE_TOKEN?.slug

  let dot = 'bg-ink-3'
  let text: React.ReactNode = 'Connecting to the live feed…'
  // What a phone shows, so the strip stays one line and the page doesn't jump when a round ends.
  let short: React.ReactNode = 'Connecting…'
  if (state === 'reconnecting') {
    dot = 'bg-red'
    text = 'Live feed interrupted. Reconnecting…'
    short = 'Feed interrupted. Reconnecting…'
  } else if (m && PRACTICE_RUN) {
    dot = 'bg-amber'
    short = null
    text = (
      <>
        <strong className="font-semibold text-amber">What you&rsquo;re seeing:</strong> a listing, simulated. The ${universe?.symbol} trades are real; the pot is pretend, and the winners are who it would have paid.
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
  } else if (m && m.until != null) {
    // Before the stage here too: a round that ended pays nobody.
    dot = 'bg-amber'
    const over = `${money.fmt(marketCap(m, m.until))} market cap`
    short = `Payouts paused until a new high: ${over}`
    text = (
      <>
        <strong className="font-semibold text-amber">Payouts are paused until a new all-time high,</strong> above a {over}. The pot keeps every SOL until then.
      </>
    )
  } else if (m && m.snap.payouts === 'paused') {
    // Before the stage: with payouts off, a round that ended pays nobody.
    dot = 'bg-amber'
    short = 'Practice rounds. Nothing is sent.'
    text = (
      <>
        <strong className="font-semibold text-amber">Practice rounds.</strong> Payouts are off: each round shows who it would pay, sends nothing, and the pot keeps every fee.
        {!m.snap.historyDone && <span className="text-ink-3"> Still importing older trades.</span>}
      </>
    )
  } else if (m && stage) {
    dot = 'bg-amber animate-pulse'
    short = stage.sig ? (
      <>
        Round {stage.round} payout sent.{' '}
        <a href={solscanTx(stage.sig)} target="_blank" rel="noopener noreferrer" className={TAP}>
          See it on Solscan ↗
        </a>
      </>
    ) : (
      `Round ${stage.round} ended. Checking who gets paid…`
    )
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
  } else if (m && m.openedAt != null) {
    dot = 'bg-mint animate-pulse'
    short = 'New all-time high: payouts are back on.'
    text = (
      <>
        <strong className="font-semibold text-mint">New all-time high: payouts are back on.</strong> The pot holds {money.fmt(m.pot)}, and {stillNeeds(m) == null ? 'the next 0:00 pays whoever is in line.' : `it pays from ${money.fmt(stillNeeds(m)!)}.`}
      </>
    )
  } else if (m && nobodyPaidYet(m)) {
    const n = qualifying(m)
    const could = paysOrEnds(m) === 'pays'
    const needs = stillNeeds(m)
    const [head, why] = could
      ? [`Round ${m.round} could be the first payout:`, `${n} ${n === 1 ? 'wallet qualifies' : 'wallets qualify'} at 0:00 if the price stays here.`]
      : needs != null
        ? ['The first pot is filling:', `it holds ${money.fmt(m.pot)} of the ${money.fmt(needs)} it takes to pay. Until then every round rolls over and it grows.`]
        : n > 0
          ? ['Why no payout yet?', 'The pot is still too small to send, so it rolls over and grows.']
          : ['Why no payout yet?', m.results.some(r => r.small) ? 'No round has ended yet with enough in the pot and somebody in line, so it rolls over and grows.' : 'Nobody met every rule when a round ended, so the whole pot rolls over and grows.']
    dot = 'bg-mint'
    short = (
      <>
        {could ? `${n} in line for the first payout.` : needs != null ? `First pot: ${money.fmt(m.pot)} of ${money.fmt(needs)}.` : 'Nobody paid yet.'}{' '}
        {/* Winners is about our own coin. Another project’s page gives its reasons itself. */}
        {ours && (
          <Link href="/winners" className={TAP}>
            See why →
          </Link>
        )}
      </>
    )
    text = (
      <>
        <strong className="font-semibold text-ink">{head}</strong> {why}{' '}
        {ours && (
          <Link href="/winners" className="whitespace-nowrap text-accent-text hover:underline">
            {could ? 'Why none yet →' : 'See why →'}
          </Link>
        )}
      </>
    )
  } else if (m && last) {
    const paid = `Round ${last.round} paid ${last.winners.length} ${last.winners.length === 1 ? 'holder' : 'holders'} ${money.fmt(last.winners.reduce((sum, w) => sum + w.sol, 0))}.`
    const link = (
      <Link href={`/t/${slug}/payouts/${last.round}`} className={TAP}>
        See it →
      </Link>
    )
    const since = settledRounds(m) - last.round
    // Once many rounds have rolled over, all payouts together say more than the last one.
    const ever = m.lastPaid && m.paidWallets ? `${m.paidWallets} ${m.paidWallets === 1 ? 'wallet' : 'wallets'} paid ${money.fmt(m.paidOutSol)} so far.` : null
    const all = (
      <Link href={ours ? '/winners' : `/t/${slug}/payouts`} className={TAP}>
        See who →
      </Link>
    )
    dot = 'bg-mint'
    short = ever ? <>{ever} {all}</> : <>{paid} {link}</>
    text = (
      <>
        <strong className="font-semibold text-ink">Live on Solana.</strong> {ever ?? paid} {ever ? all : link}
        {since > 1 && (
          <span className="text-ink-3">
            {' '}
            {ever ? 'The last payout' : 'That'} was {ago(m.now - last.at).replace(/ h .*min/, ' h')}. The pot has rolled over {since} rounds since, and holds {money.fmt(m.pot)}.
          </span>
        )}
        {!m.snap.historyDone && <span className="text-ink-3"> Still importing older trades.</span>}
      </>
    )
  } else if (m) {
    dot = 'bg-mint'
    short = 'Live on Solana. Real trades, real payouts.'
    text = (
      <>
        <strong className="font-semibold text-ink">Live on Solana.</strong> Real ${universe?.symbol} trades. When a round ends, the pot pays the deepest qualifying holders in SOL, or rolls over if nobody qualifies or it isn’t full yet.
        {!m.snap.historyDone && <span className="text-ink-3"> Still importing older trades.</span>}
      </>
    )
  }

  return (
    <div className="border-b border-line bg-deep text-xs">
      <div className="mx-auto flex min-h-8 max-w-7xl items-center gap-2 px-4 py-1 text-ink-2 sm:px-6">
        <span className={`inline-block size-1.5 shrink-0 rounded-full ${dot}`} aria-hidden />
        {short && <p className="min-w-0 whitespace-nowrap lg:hidden">{short}</p>}
        <p className={`min-w-0 ${short ? 'max-lg:hidden' : ''}`}>{text}</p>
      </div>
      {/* The end of a round is announced by RoundShow. */}
      <p role="status" className="sr-only">
        {state === 'reconnecting' ? 'Live feed interrupted. Reconnecting.' : ''}
      </p>
    </div>
  )
}
