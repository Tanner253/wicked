'use client'

import { useState } from 'react'
import { DepthStage, StageLegend } from '@/components/market/DepthStage'
import { Ledger } from '@/components/market/Ledger'
import { PayoutList } from '@/components/market/PayoutList'
import { Sparkline } from '@/components/market/Sparkline'
import { useListing } from '@/data/hooks'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { TOKEN_SUPPLY } from '@/demo/tokens'
import { splitPot } from '@/engine/payout'
import { winners } from '@/engine/ranking'
import { pct, sol } from '@/lib/format'
import { GOT, got } from '@/lib/got'

function Loading({ h = 'h-96' }: { h?: string }) {
  return <div className={`${h} animate-pulse rounded-2xl bg-deep/60`} aria-busy="true" aria-label="Loading market" />
}

/** Placeholder while a token page's slug resolves; `tall` matches the board's stage. */
export function Skeleton({ tall = false }: { tall?: boolean }) {
  return tall ? (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <Loading h="h-[560px]" />
    </div>
  ) : (
    <Loading />
  )
}

export function TokenBoard({ slug }: { slug: string }) {
  const listing = useListing(slug)
  const [picked, setPicked] = useState<string | null>(null)
  if (!listing) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Loading h="h-[560px]" />
      </div>
    )
  }
  const { market } = listing
  const ranked = market.ranked()
  const inLine = winners(ranked, market.rules)
  const pay = splitPot(market.pot, inLine.length, market.rules, inLine.map(r => r.verdict.lossSol)).winners

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 pt-8 pb-4 sm:px-6">
        <h2 className="display text-2xl font-semibold sm:text-3xl">Who gets paid at 0:00</h2>
        <p className="mt-2 max-w-3xl text-ink-2">
          Each dot is a wallet. The lower it sits, the further the price is below its counted average buy. Numbered dots get paid if the round ends now,
          each at most what it&rsquo;s down. Tap any dot for its checklist.
        </p>
      </div>
      <div className="border-y border-line">
        <div className="mx-auto max-w-[1600px]">
          <DepthStage market={market} ranked={ranked} picked={picked} onPick={setPicked} />
        </div>
      </div>
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="py-4">
          <StageLegend rules={market.rules} />
        </div>
        <div className="grid gap-12 pt-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Ledger market={market} ranked={ranked} picked={picked} onPick={setPicked} />
          <aside className="grid content-start gap-10">
            <section aria-labelledby="inline-heading">
              <h2 id="inline-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
                If the round ended now
              </h2>
              {inLine.length === 0 ? (
                <p className="mt-3 text-sm text-ink-3">Nobody qualifies yet. The pot rolls over unless someone does by 0:00.</p>
              ) : (
                <ol className="mt-3 grid gap-2">
                  {inLine.map((r, i) => (
                    <li key={r.holder.wallet} className="flex items-center justify-between gap-3 border-b border-line pb-2 text-sm">
                      <span className="font-mono text-ink-2">
                        <span className="text-mint">#{r.place}</span> {r.holder.wallet.slice(0, 4)}…{r.holder.wallet.slice(-4)}
                      </span>
                      <span className="flex gap-3 font-mono">
                        <span className="text-red">{pct(r.verdict.drawdownPct)}</span>
                        <span className={`tabular ${GOT}`}>{got(pay[i] ?? 0)}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section aria-labelledby="last-heading">
              <h2 id="last-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
                Last payouts
              </h2>
              <div className="mt-3">
                <PayoutList market={market} limit={3} slug={slug} />
              </div>
            </section>
          </aside>
        </div>
      </div>
    </>
  )
}

const OUTCOMES: [string, string][] = [
  ['paid', 'The round’s winners were paid in one transaction.'],
  ['rolled over', 'Nobody qualified, or the pot was under 0.01 SOL. The pot carried over.'],
  ['practice', 'Payouts were off. It shows who it would have paid; nothing was sent and the pot carried over.'],
  ['missed', 'No payout ran for the round. The pot carried over.'],
  ['failed', 'The payout transaction did not land, so nothing left the pot. It carried over.'],
]

export function TokenPayouts({ slug }: { slug: string }) {
  const listing = useListing(slug)
  if (!listing) return <Loading />
  const { market } = listing
  const paidRounds = market.results.filter(r => r.winners.length).length
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <PayoutList market={market} detailed slug={slug} />
      <aside className="text-sm text-ink-3">
        <p>
          <span className="font-mono text-2xl text-ink">{paidRounds}</span> of the last {market.results.length} rounds {PRACTICE_RUN ? 'would have paid' : 'paid'} out. A round with nobody
          qualifying rolls its whole pot into the next. A paid round also keeps any share above what its winner is down.
        </p>
        <p className="mt-4">
          {PRACTICE_RUN
            ? 'This is a practice run, so no round sends anything and none has a transaction. Open a round to run the rules over it again in your browser.'
            : IS_LIVE
            ? 'Every paid round links to its transaction on Solscan. Open a round to run the rules over it again in your browser.'
            : 'Open a round to run the rules over it again in your browser. A live round also links to its transaction on Solscan; demo data has none, and this page says so instead of inventing one.'}
        </p>
        <dl className="mt-8 grid gap-3 border-t border-line pt-6">
          <p className="font-mono text-[11px] tracking-wider uppercase">How a round can end</p>
          {OUTCOMES.map(([status, meaning]) => (
            <div key={status}>
              <dt className="font-mono text-xs text-ink-2">{status}</dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
      </aside>
    </div>
  )
}

export function TokenStats({ slug }: { slug: string }) {
  const listing = useListing(slug)
  if (!listing) return <Loading />
  const { market } = listing
  const ranked = market.ranked().filter(r => r.holder.balance > 0)
  const counts = market.counts ?? {
    qualify: ranked.filter(r => r.verdict.eligible).length,
    holding: ranked.filter(r => r.verdict.checks.find(c => !c.ok)?.id === 'held').length,
    profit: ranked.filter(r => (r.verdict.drawdownPct ?? 0) > 0).length,
  }
  const paid = market.results.flatMap(r => r.winners)
  const avgDrawdown = paid.length ? paid.reduce((s, w) => s + w.drawdownPct, 0) / paid.length : null
  const change = market.startPrice > 0 ? ((market.price - market.startPrice) / market.startPrice) * 100 : 0
  // For the skeptic: is the pot spread around, or does one wallet keep taking it?
  const byWallet = new Map<string, { sol: number; wins: number }>()
  for (const w of paid) {
    const e = byWallet.get(w.wallet) ?? { sol: 0, wins: 0 }
    byWallet.set(w.wallet, { sol: e.sol + w.sol, wins: e.wins + 1 })
  }
  const paidTotal = paid.reduce((s, w) => s + w.sol, 0)
  const topShare = paidTotal > 0 ? (Math.max(...[...byWallet.values()].map(e => e.sol)) / paidTotal) * 100 : null
  const repeat = [...byWallet.values()].filter(e => e.wins > 1).length

  const paidRounds = market.results.filter(r => r.winners.length).length
  const hero: [string, string, string][] = [
    [PRACTICE_RUN ? 'Would have paid holders' : 'Paid to holders', `${sol(market.paidOutSol, 2)} SOL`, `across ${paid.length} ${PRACTICE_RUN ? 'practice' : 'winner'} payouts`],
    ['Rounds settled', String(market.round - 1), `${paidRounds} ${PRACTICE_RUN ? 'would have paid' : 'paid'} someone; the rest carried over`],
    ['Avg winner vs its buy', pct(avgDrawdown), 'how far down winners were when paid'],
  ]
  const spread: [string, string, string?][] = [
    [PRACTICE_RUN ? 'Wallets picked' : 'Wallets ever paid', String(byWallet.size)],
    ['Top wallet\u2019s share', topShare == null ? '\u2013' : `${topShare.toFixed(0)}%`, 'Over about 50% across 5+ payouts is a warning sign.'],
    [PRACTICE_RUN ? 'Picked more than once' : 'Paid more than once', String(repeat)],
    ['Winner payouts', String(paid.length)],
  ]
  const marketTiles: [string, string][] = [
    ['Volume', `${sol(market.volumeSol, 1)} SOL`],
    [PRACTICE_RUN ? 'To buy and burn' : 'To burn $WICK', `${sol(market.burnSpentSol + market.burnOwedSol, 2)} SOL`],
    ['Since launch', pct(change)],
    ['Market cap', `${sol(market.price * TOKEN_SUPPLY, 1)} SOL`],
    ['Holders', String(market.holderCount ?? ranked.length)],
  ]
  const label = 'font-mono text-[11px] tracking-wider text-ink-3 uppercase'

  return (
    <div className="grid gap-14">
      <dl className="grid gap-8 border-y border-line py-8 sm:grid-cols-3">
        {hero.map(([name, value, note]) => (
          <div key={name}>
            <dt className={label}>{name}</dt>
            <dd className="display mt-2 text-5xl font-semibold tabular sm:text-6xl">{value}</dd>
            <dd className="mt-1 text-sm text-ink-3">{note}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="spread-heading">
        <h2 id="spread-heading" className={label}>
          Is the pot spread around?
        </h2>
        <dl className="mt-5 grid grid-cols-2 gap-y-8 md:grid-cols-4">
          {spread.map(([name, value, note]) => (
            <div key={name} className="border-l-2 border-accent pl-4">
              <dt className={label}>{name}</dt>
              <dd className="display mt-1 text-3xl font-semibold tabular">{value}</dd>
              {note && <dd className="mt-1 max-w-[14rem] text-xs text-ink-3">{note}</dd>}
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="market-heading">
        <h2 id="market-heading" className={label}>
          The market
        </h2>
        <dl className="mt-5 grid grid-cols-2 gap-y-6 md:grid-cols-5">
          {marketTiles.map(([name, value]) => (
            <div key={name} className="border-l border-line pl-4">
              <dt className={label}>{name}</dt>
              <dd className="mt-1 font-mono text-xl tabular">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="price-heading">
        <h2 id="price-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
          Price, whole history
        </h2>
        <Sparkline prices={market.prices} points={2000} className="mt-4 h-56 w-full" />
      </section>
      <section aria-labelledby="mix-heading">
        <h2 id="mix-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
          Where holders stand right now
        </h2>
        <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-line">
          <span className="bg-mint" style={{ width: `${(counts.qualify / ranked.length) * 100}%` }} />
          <span className="bg-amber" style={{ width: `${(counts.holding / ranked.length) * 100}%` }} />
          <span className="bg-ink-3/50" style={{ width: `${(counts.profit / ranked.length) * 100}%` }} />
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-3">
          <li>
            <span className="font-mono text-mint">{counts.qualify}</span> qualify
          </li>
          <li>
            <span className="font-mono text-amber">{counts.holding}</span> still in the hold
          </li>
          <li>
            <span className="font-mono text-ink-2">{counts.profit}</span> in profit
          </li>
        </ul>
      </section>
    </div>
  )
}
