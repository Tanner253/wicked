import Link from 'next/link'
import { Money } from '@/components/site/Money'
import type { MarketView, PaidWinner, RoundResult } from '@/data/view'
import { rulesWith } from '@/engine/ballot'
import type { Rules } from '@/engine/rules'
import { PRACTICE_RUN, solscanTx } from '@/live/public'
import { capOf } from '@/lib/cap'
import { ago, ordinal, pct, sol } from '@/lib/format'
import { GOT } from '@/lib/got'
import { nameOf, type NameMode } from './names'

/** Settled rounds, newest first: who was paid, how much, and where the rest went. */
export function PayoutList({
  market,
  limit,
  names = 'address',
  detailed = false,
  slug,
}: {
  market: MarketView
  limit?: number
  names?: NameMode
  detailed?: boolean
  /** The listing these rounds belong to; links each round to its share page. */
  slug?: string
}) {
  const results = limit ? market.results.slice(0, limit) : market.results
  if (results.length === 0) return <p className="text-sm text-ink-3">No rounds settled yet.</p>

  return (
    <ol className="divide-y divide-line border-y border-line">
      {results.map(r => (
        <li key={r.round} className="rise-in py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-mono text-xs tracking-wider text-ink-2 uppercase">
              {slug ? (
                <Link prefetch={false} href={`/t/${slug}/payouts/${r.round}`} className="hover:text-ink hover:underline">
                  Round {r.round}
                </Link>
              ) : (
                <>Round {r.round}</>
              )}{' '}
              <span className="text-ink-3">· {ago(market.now - r.at)}</span>
              {slug && r.winners.length > 0 && (
                <Link prefetch={false} href={`/t/${slug}/payouts/${r.round}`} className="-my-3 ml-1 inline-flex min-h-11 items-center px-1 normal-case tracking-normal text-accent-text hover:underline">
                  {PRACTICE_RUN ? 'details' : 'share'} →
                </Link>
              )}
            </p>
            <p className="font-mono text-xs text-ink-3">pot <Money sol={r.potBefore} /></p>
          </div>
          {r.winners.length === 0 || (r.status && r.status !== 'paid') ? (
            <>
              <p className="mt-1.5 text-sm text-ink-3">{r.practice ? PRACTICED : CARRIED[r.status ?? 'rollover']}</p>
              {r.practice && <WouldPay market={market} winners={r.practice.winners} names={names} />}
            </>
          ) : (
            <ul className="mt-1.5 grid gap-1">
              {r.winners.map((w, i) => (
                <li key={w.wallet} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate">
                    <span className="mr-2 font-mono text-[11px] text-ink-3">{ordinal(w.place)}</span>
                    <span className={nameOf(market, w.wallet, names).isYou ? 'font-semibold text-white' : 'font-mono text-ink-2'}>
                      {nameOf(market, w.wallet, names).name}
                    </span>
                    <span className="ml-2 font-mono text-xs text-red">{pct(w.drawdownPct)}</span>
                  </span>
                  <span className={`shrink-0 font-mono text-sm tabular ${GOT}`}>
                    {capOf(r.potBefore, r.winners, rulesWith(market.rules, r.ran)).capped[i] && (
                      <span className="mr-2 text-[11px] text-amber" title="Paid what this wallet was down, less than its place’s share">
                        capped
                      </span>
                    )}
                    {PRACTICE_RUN ? 'would get ' : '+'}
                    <Money sol={w.sol} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          {detailed && <Breakdown r={r} rules={market.rules} />}
        </li>
      ))}
    </ol>
  )
}

/** Why a round paid nobody. Every one of these leaves the pot where it was. */
export const CARRIED: Record<NonNullable<RoundResult['status']>, string> = {
  paid: 'Nobody qualified. The pot rolled into the next round.',
  rollover: 'Nobody qualified. The pot rolled into the next round.',
  paused: 'Payouts were switched off. The pot carried into the next round.',
  missed: 'No payout ran for this round. The pot carried into the next one.',
  failed: 'The payout did not go through, so nothing left the pot. It carried into the next round.',
}

/** A round worked out in full while payouts are off. */
export const PRACTICED = 'Practice round: payouts are off, so nothing was sent and the pot carried over.'

/** Who a practice round would have paid. Never green and never signed with a plus: nobody got this. */
function WouldPay({ market, winners, names }: { market: MarketView; winners: readonly PaidWinner[]; names: NameMode }) {
  if (winners.length === 0) return <p className="mt-1 text-sm text-ink-3">It would have paid nobody.</p>
  return (
    <ul className="mt-1.5 grid gap-1">
      {winners.map(w => (
        <li key={w.wallet} className="flex items-center justify-between gap-3 text-sm">
          <span className="min-w-0 truncate">
            <span className="mr-2 font-mono text-[11px] text-ink-3">{ordinal(w.place)}</span>
            <span className="font-mono text-ink-3">{nameOf(market, w.wallet, names).name}</span>
            <span className="ml-2 font-mono text-xs text-ink-3">{pct(w.drawdownPct)}</span>
          </span>
          <span className="shrink-0 font-mono text-xs text-amber tabular">would get <Money sol={w.sol} /></span>
        </li>
      ))}
    </ul>
  )
}

function Proof({ r }: { r: RoundResult }) {
  if (r.sig) {
    return (
      <a href={solscanTx(r.sig)} target="_blank" rel="noopener noreferrer" className="text-accent-text hover:underline">
        {r.sig.slice(0, 8)}… on Solscan ↗
      </a>
    )
  }
  if (r.status) return <span className="text-ink-2">{PRACTICE_RUN ? 'practice run, nothing was sent' : 'none, nothing was sent'}</span>
  return <span className="text-amber">demo data, no transaction</span>
}

function Breakdown({ r, rules }: { r: RoundResult; rules: Rules }) {
  const held = r.winners.length ? capOf(r.potBefore, r.winners, rulesWith(rules, r.ran)).heldBack : 0
  return (
    <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-ink-3">
      <div>
        <dt className="inline">winners </dt>
        <dd className="inline text-ink-2">{sol(r.winners.reduce((s, w) => s + w.sol, 0))} SOL</dd>
      </div>
      <div>
        <dt className="inline">to buy and burn $WICK </dt>
        <dd className="inline text-ink-2">{sol(r.split.burn)} SOL</dd>
      </div>
      <div>
        <dt className="inline">platform </dt>
        <dd className="inline text-ink-2">{sol(r.split.platform)} SOL</dd>
      </div>
      <div>
        <dt className="inline">rolled into the next pot </dt>
        <dd className="inline text-ink-2">{sol(r.split.carry)} SOL</dd>
      </div>
      {held > 0 && (
        <div>
          <dt className="inline">of that, held back by the loss cap </dt>
          <dd className="inline text-amber">{sol(held)} SOL</dd>
        </div>
      )}
      <div>
        <dt className="inline">proof </dt>
        <dd className="inline">
          <Proof r={r} />
        </dd>
      </div>
    </dl>
  )
}
