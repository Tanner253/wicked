'use client'

import Link from 'next/link'
import { useRef, useState } from 'react'
import { Ledger } from '@/components/market/Ledger'
import { LiveChart, type Focus } from '@/components/market/LiveChart'
import { PayoutList } from '@/components/market/PayoutList'
import { Sparkline } from '@/components/market/Sparkline'
import { useWallet, WalletCard } from '@/components/market/WalletCard'
import { Money, useMoney } from '@/components/site/Money'
import { AddToPot } from './AddToPot'
import { Dip } from './Dip'
import { MyWallet } from './MyWallet'
import { VotePanel } from './VotePanel'
import { WhyNobody } from './WhyNobody'
import { useFastFeed, useListing } from '@/data/hooks'
import { paidRounds, usePaidBefore } from '@/data/paid-rounds'
import { usePrices, type Prices } from '@/data/price-life'
import { lastPaidOf, marketCap, onlyLast, settledRounds, type MarketView, type RoundResult } from '@/data/view'
import { IS_LIVE, PAYOUT_WALLET, PRACTICE_RUN } from '@/live/public'
import { describeRules } from '@/engine/listing'
import { splitPot, tooSmall } from '@/engine/payout'
import { stillNeeds } from '@/lib/pot-fill'
import { closeWindow, twap } from '@/engine/price'
import { winners, type Ranked } from '@/engine/ranking'
import type { Verdict } from '@/engine/rules'
import { priceAt, thin } from '@/lib/chart'
import type { Holds } from '@/lib/answer'
import { ago, pct, shortAddress } from '@/lib/format'
import { GOT } from '@/lib/got'
import { useMyWallet } from '@/lib/my-wallet'
import { nextInLine } from '@/lib/next-in-line'
import { isPractice } from '@/lib/practice-finish'

function Loading({ h = 'h-96' }: { h?: string }) {
  return <div className={`${h} animate-pulse rounded-2xl bg-deep/60`} aria-busy="true" aria-label="Loading market" />
}

/** Placeholder while a token page's slug resolves; `tall` matches the board. */
export function Skeleton({ tall = false }: { tall?: boolean }) {
  return tall ? (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <Loading h="h-[620px]" />
    </div>
  ) : (
    <Loading />
  )
}

export function TokenBoard({ slug }: { slug: string }) {
  const listing = useListing(slug)
  const prices = usePrices(slug, listing?.market ?? null)
  useFastFeed()
  if (!listing) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <Loading h="h-[620px]" />
      </div>
    )
  }
  return <Board market={listing.market} prices={prices} slug={slug} ticker={listing.token.ticker} votes={PRACTICE_RUN || listing.token.platform === true} />
}

const stillWaiting = (r: Ranked) => r.holder.balance > 0 && !r.holder.sold && !r.holder.movedOut && (r.verdict.drawdownPct ?? 0) < 0

/** Whether the price is all that keeps a wallet out of the line. */
const onlyPrice = (v: Verdict | null) => v != null && !v.eligible && v.checks.every(c => c.ok || c.id === 'inLoss' || c.id === 'lossSize')

const winnersOf = (r: RoundResult) => (r.winners.length ? r.winners : (r.practice?.winners ?? []))

function Board({ market, prices, slug, ticker, votes }: { market: MarketView; prices: Prices; slug: string; ticker: string; votes: boolean }) {
  const before = usePaidBefore(slug)
  const [picked, setPicked] = useState<string | null>(null)
  const [roundNo, setRoundNo] = useState<number | null>(null)
  const money = useMoney()
  const ranked = market.ranked()
  const inLine = winners(ranked, market.rules)
  const mine = useMyWallet()
  const myStand = useWallet(mine, market, ranked)
  const me = market.youAddress ?? mine
  const pay = splitPot(market.pot, inLine.length, market.rules, inLine.map(r => r.verdict.lossSol)).winners
  // The same test settlement makes: a pot too small to send carries over whole.
  const small = market.minPot != null && inLine.length > 0 && tooSmall(market.pot, pay, market.minPot)
  // Until the pot is full, what the places would get from the smallest one that pays.
  const needs = small ? stillNeeds(market) : null
  const wouldPay = needs == null ? null : splitPot(needs, inLine.length, market.rules, inLine.map(r => r.verdict.lossSol)).winners
  const paused = market.holdsBack === 'high'
  const holds: Holds = paused ? 'high' : small ? 'small' : (market.holdsBack ?? null)
  const getsAt = (place: number | null) => (place == null || small || paused ? null : (pay[place - 1] ?? null))

  // A finished round to look into, and which of its winners; otherwise the wallet picked, yours, the first in line, or the deepest one still waiting.
  // The feed has the latest rounds; the chart goes back further, to every one that paid.
  const older = paidRounds(market, before).filter(r => !market.results.some(m => m.round === r.round))
  const rounds = [...market.results, ...older]
  const round = roundNo == null ? null : (rounds.find(r => r.round === roundNo) ?? null)
  const paid = round ? winnersOf(round) : []
  const winner = paid.find(w => w.wallet === picked) ?? paid[0]
  const wallet = round ? (winner?.wallet ?? null) : (picked ?? market.youAddress ?? (myStand.holder ? mine : null) ?? inLine[0]?.holder.wallet ?? ranked.find(stillWaiting)?.holder.wallet ?? null)
  const stand = useWallet(wallet, market, ranked)

  let focus: Focus | null = null
  if (round && winner) {
    const close = round.price ?? twap(market.prices, ...closeWindow(round.at, market.rules)) ?? priceAt(prices.points, round.at)
    focus = {
      wallet: winner.wallet,
      entry: close / (1 + winner.drawdownPct / 100),
      drawdownPct: winner.drawdownPct,
      buys: stand.buys.filter(b => b.at <= round.at),
      since: stand.holder?.firstBuyAt ?? null,
      place: winner.place,
      getsSol: winner.sol,
    }
  } else if (!round && wallet) {
    focus = {
      wallet,
      entry: stand.verdict?.entry ?? null,
      drawdownPct: stand.verdict?.drawdownPct ?? null,
      buys: stand.buys,
      since: stand.holder?.firstBuyAt ?? null,
      place: stand.place,
      getsSol: getsAt(stand.place),
      waitsFor: stand.verdict?.blocker ?? null,
      qualifyAt: onlyPrice(stand.verdict) ? stand.verdict!.qualifyAt : null,
    }
  }

  const pick = (address: string | null) => {
    setRoundNo(null)
    setPicked(address)
  }
  const look = (n: number | null, address: string | null = null) => {
    setPicked(address)
    setRoundNo(n)
  }
  // On a phone the lists sit screens below the chart: a tap that changes it brings it back into view.
  const chart = useRef<HTMLDivElement>(null)
  const show = () => {
    const el = chart.current
    const top = el?.getBoundingClientRect().top ?? 0
    if (!el || innerWidth >= 1024 || (top >= 96 && top < innerHeight * 0.6)) return
    el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el.focus({ preventScroll: true })
  }
  const next = inLine.length === 0 ? nextInLine(ranked, market.price).slice(0, 5) : []
  // When the latest rounds all rolled over, the last one that paid still belongs on the list.
  const lastPaid = lastPaidOf(market)
  const paidBefore = lastPaid && !market.results.slice(0, 6).some(r => r.round === lastPaid.round) ? lastPaid : null
  const biggestPot = Math.max(...market.results.slice(0, 6).map(r => r.potBefore), 1e-9)
  const pickAndShow = (address: string | null) => {
    pick(address)
    show()
  }

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6">
      <div className="grid grid-cols-1 gap-x-10 gap-y-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 grid-cols-1 content-start gap-5">
          <MyWallet
            address={mine}
            stand={myStand}
            market={market}
            slug={slug}
            ticker={ticker}
            gets={getsAt(myStand.place) ? money.fmt(getsAt(myStand.place)!) : null}
            holds={holds}
            shown={!round && wallet === mine}
            onShow={() => pickAndShow(mine)}
          />
          <div ref={chart} tabIndex={-1} className="scroll-mt-32 min-w-0 outline-none">
            <LiveChart market={market} prices={prices} rounds={rounds} me={me} ranked={ranked} focus={focus} round={round} onPick={round ? setPicked : pick} onRound={look} />
          </div>
          {paid.length > 1 && (
            <div role="group" aria-label={`Wallets picked in round ${round!.round}`} className="flex flex-wrap gap-2">
              {paid.map(w => (
                <button
                  key={w.wallet}
                  type="button"
                  aria-pressed={w.wallet === winner?.wallet}
                  onClick={() => setPicked(w.wallet)}
                  className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 font-mono text-xs sm:min-h-9 ${w.wallet === winner?.wallet ? 'border-amber bg-amber/10 text-ink' : 'border-line text-ink-2 hover:text-ink'}`}
                >
                  #{w.place} {w.wallet === me ? 'You' : shortAddress(w.wallet)} <span className="text-amber">{money.fmt(w.sol)}</span>
                </button>
              ))}
            </div>
          )}
          {wallet && <WalletCard key={wallet} address={wallet} stand={stand} market={market} />}
        </div>

        <aside className="grid content-start gap-9 lg:row-span-2">
          <section aria-labelledby="inline-heading">
            <h2 id="inline-heading" className={HEAD}>
              If the price stays here
            </h2>
            {inLine.length === 0 ? (
              <>
                <p className="mt-2 text-sm text-ink-2">Nobody qualifies at 0:00, so nothing is paid and the whole pot rolls over.</p>
                {next.length > 0 && (
                  <>
                    <h3 className="mt-4 text-sm font-semibold">Who a dip puts in line first</h3>
                    <ol className="mt-1.5 divide-y divide-line border-y border-line">
                      {next.map(n => (
                        <li key={n.wallet}>
                          <button type="button" onClick={() => pickAndShow(n.wallet)} aria-pressed={!round && wallet === n.wallet} className={ROW}>
                            <span className="font-mono text-ink-2">{n.wallet === me ? 'You' : shortAddress(n.wallet)}</span>
                            <span className="flex gap-3 font-mono tabular">
                              <span className="text-mint">under {money.fmt(marketCap(market, n.at))}</span>
                              <span className="w-14 text-right text-ink-3">{n.away >= 0.05 ? pct(-n.away) : 'now'}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ol>
                    <p className="mt-2 text-sm text-ink-3">Each is in line once the average market cap of the last {market.rules.closeWindowMinutes} minutes before 0:00 is under its number.</p>
                  </>
                )}
                <h3 className="mt-5 text-sm font-semibold">Why nobody is in line now</h3>
                <WhyNobody market={market} className="mt-2" />
              </>
            ) : (
              <ol className="mt-2 divide-y divide-line border-y border-line">
                {inLine.map((r, i) => (
                  <li key={r.holder.wallet}>
                    <button type="button" onClick={() => pickAndShow(r.holder.wallet)} aria-pressed={!round && wallet === r.holder.wallet} className={ROW}>
                      <span className="font-mono text-ink-2">
                        <span className="text-mint">#{r.place}</span> {r.holder.wallet === me ? 'You' : shortAddress(r.holder.wallet)}
                      </span>
                      <span className="flex gap-3 font-mono tabular">
                        <span className="text-red-text">{pct(r.verdict.drawdownPct)}</span>
                        {!small && <span className={paused ? 'text-ink-2' : GOT}>{money.fmt(pay[i] ?? 0)}</span>}
                        {wouldPay && <span className="text-ink-2">{money.fmt(wouldPay[i] ?? 0)}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {inLine.length > 0 && !small && market.holdsBack && <p className="mt-2 text-sm text-ink-3">{paused ? 'Payouts are paused until a new all-time high' : 'Payouts are switched off'}, so 0:00 sends nothing and the pot carries over.</p>}
            {inLine.length > 0 && !small && !market.holdsBack && (
              <p className="mt-2 text-sm text-ink-3">
                That is what 0:00 pays. It counts the average price of the last {market.rules.closeWindowMinutes} minutes, and selling puts a wallet out.
              </p>
            )}
            {small && (
              <p className="mt-2 text-sm text-ink-3">
                {needs == null
                  ? 'The pot is still too small to pay, so it would carry over.'
                  : `The amounts are for a pot of ${money.fmt(needs)}, the smallest that pays. It holds ${money.fmt(market.pot)} now, so this round would roll over. Selling puts a wallet out.`}
              </p>
            )}
            <PotRules market={market} votes={votes} />
          </section>

          <Dip market={market} me={me} />

          <section aria-labelledby="last-heading">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="last-heading" className={HEAD}>
                Past rounds
              </h2>
              <Link href={`/t/${slug}/payouts`} className="inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline sm:min-h-0">
                all payouts →
              </Link>
            </div>
            {market.results.length === 0 ? (
              <p className="mt-2 text-sm text-ink-3">No round has ended yet. Each one shows up here, with who it {PRACTICE_RUN ? 'would have paid' : 'paid'}.</p>
            ) : (
              <ol className="mt-2 divide-y divide-line border-y border-line">
                {market.results.slice(0, 6).map(r => {
                  const got = winnersOf(r)
                  const sum = got.reduce((s, w) => s + w.sol, 0)
                  const amber = PRACTICE_RUN || r.practice
                  return (
                    <li key={r.round} className="flex items-stretch">
                      <button type="button" onClick={() => {
                          const open = round?.round !== r.round
                          look(open ? r.round : null)
                          if (open) show()
                        }} aria-pressed={round?.round === r.round} className="grid min-h-11 min-w-0 flex-1 content-center gap-1 px-1 py-2 text-left text-sm hover:bg-ink/[0.04] aria-pressed:bg-ink/[0.07]">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="whitespace-nowrap text-ink-2">
                            <span className="font-mono">Round {r.round}</span> <span className="text-xs text-ink-3">{ago(market.now - r.at).replace(/ h .*min/, ' h')}</span>
                          </span>
                          {got.length ? (
                            <span className={`font-mono text-[13px] whitespace-nowrap tabular ${amber ? 'text-amber' : 'text-mint'}`}>{amber ? money.fmt(sum) : `+${money.fmt(sum)} paid`}</span>
                          ) : (
                            <span className="font-mono text-[13px] text-ink-3 tabular">{money.fmt(r.potBefore)} kept</span>
                          )}
                        </span>
                        {/* The pot, against the biggest one listed, and how much of it was paid. */}
                        <span aria-hidden className="block h-1 bg-ink/25" style={{ width: `${Math.max(2, (r.potBefore / biggestPot) * 100)}%` }}>
                          {sum > 0 && <span className={`block h-full min-w-0.5 ${amber ? 'bg-amber' : 'bg-mint'}`} style={{ width: `${Math.min(1, sum / Math.max(r.potBefore, 1e-9)) * 100}%` }} />}
                        </span>
                      </button>
                      <Link prefetch={false} href={`/t/${slug}/payouts/${r.round}`} aria-label={isPractice(r) ? `Round ${r.round}: who a full pot would have paid` : `Check round ${r.round}`} className="inline-flex min-h-11 items-center pr-1 pl-3 font-mono text-xs whitespace-nowrap text-accent-text hover:underline">
                        {isPractice(r) ? 'finish' : 'check'} →
                      </Link>
                    </li>
                  )
                })}
                {paidBefore && (
                  <li>
                    <Link prefetch={false} href={`/t/${slug}/payouts/${paidBefore.round}`} className="flex min-h-11 items-center justify-between gap-2 px-1 py-2 text-sm hover:bg-ink/[0.04]">
                      <span className="text-ink-2">
                        Last payout: <span className="font-mono">round {paidBefore.round}</span> <span className="text-xs text-ink-3">{ago(market.now - paidBefore.at).replace(/ h .*min/, ' h')}</span>
                      </span>
                      <span className="font-mono text-[13px] whitespace-nowrap text-mint tabular">
                        +<Money sol={paidBefore.winners.reduce((s, w) => s + w.sol, 0)} /> →
                      </span>
                    </Link>
                  </li>
                )}
              </ol>
            )}
          </section>

          <section aria-labelledby="trades-heading">
            <h2 id="trades-heading" className={HEAD}>
              Live trades
            </h2>
            <TradeFeed market={market} me={me} onPick={pickAndShow} picked={round ? null : wallet} />
          </section>
        </aside>

        <div className="grid min-w-0 grid-cols-1 content-start gap-12">
          {votes && <VotePanel rules={market.rules} />}
          <Ledger market={market} ranked={ranked} me={me} picked={round ? null : wallet} onPick={pickAndShow} />
        </div>
      </div>
    </div>
  )
}

const HEAD = 'display text-xl font-semibold'
const ROW = 'flex min-h-11 w-full items-center justify-between gap-3 px-1 text-left text-sm hover:bg-ink/[0.04] aria-pressed:bg-ink/[0.07]'

/** The rules this pot pays by, folded away: they matter once, not every visit. */
function PotRules({ market, votes }: { market: MarketView; votes: boolean }) {
  const money = useMoney()
  return (
    <>
    {votes && (
      <a href="#vote" className="mt-1 flex min-h-11 items-center justify-between px-1 text-sm font-semibold text-accent-text hover:underline">
        Vote on how this pot pays
        <span aria-hidden>↓</span>
      </a>
    )}
    <details className="group border-t border-line first:mt-1 first:border-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-1 text-sm text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        How this pot pays
        <span aria-hidden className="font-mono text-accent-text transition-transform group-open:rotate-45">
          +
        </span>
      </summary>
      <ul className="grid gap-1.5 px-1 pb-2 text-sm text-ink-2">
        {describeRules(market.rules).map(label => (
          <li key={label}>{label}</li>
        ))}
        <li>
          <Link href="/how-it-works" className="text-accent-text hover:underline">
            All the rules →
          </Link>
        </li>
      </ul>
      {/* Another project's pot has a wallet of its own, where SOL somebody sends is for network fees. */}
      {IS_LIVE && !PRACTICE_RUN && votes && PAYOUT_WALLET && <AddToPot wallet={PAYOUT_WALLET} given={market.giftsSol ? money.fmt(market.giftsSol) : null} />}
    </details>
    </>
  )
}

function TradeFeed({ market, me, onPick, picked }: { market: MarketView; me: string | null; onPick: (wallet: string) => void; picked: string | null }) {
  const money = useMoney()
  const trades = market.trades.slice(0, 10)
  if (trades.length === 0) return <p className="mt-2 text-sm text-ink-3">No trades yet.</p>
  return (
    <ol className="mt-2 divide-y divide-line border-y border-line">
      {trades.map(t => (
        <li key={t.id} className="rise-in">
          <button type="button" disabled={!t.wallet} onClick={() => t.wallet && onPick(t.wallet)} aria-pressed={t.wallet != null && t.wallet === picked} className={`${ROW} disabled:hover:bg-transparent`}>
            <span className="min-w-0 truncate">
              <span className={`mr-2 font-mono text-xs ${t.side === 'buy' ? 'text-mint' : 'text-red-text'}`}>{t.buyback ? 'burn' : t.side === 'buy' ? '▲ buy' : '▼ sale'}</span>
              <span className="font-mono text-ink-2">{t.wallet ? (t.wallet === me ? 'You' : shortAddress(t.wallet)) : t.buyback ? 'buyback' : 'early holder'}</span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2.5">
              <span className="text-[11px] text-ink-3">{ago(market.now - t.at)}</span>
              <span className="font-mono text-ink tabular">{money.fmt(t.sol)}</span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  )
}

const OUTCOMES: [string, string][] = [
  ['paid', 'The round’s winners were paid in one transaction.'],
  ['rolled over', 'Nobody qualified, or the pot didn’t hold enough to pay yet. It stayed and grew.'],
  ['practice', 'Payouts were off. It shows who it would have paid; nothing was sent and the pot rolled over.'],
  ['missed', 'No payout ran for the round. The pot rolled over.'],
  ['failed', 'The payout transaction did not land, so nothing left the pot. It rolled over.'],
]

export function TokenPayouts({ slug }: { slug: string }) {
  const listing = useListing(slug)
  const before = usePaidBefore(slug)
  const [every, setEvery] = useState(false)
  if (!listing) return <Loading />
  const { market } = listing
  const paid = paidRounds(market, before)
  // Live, that is every payout there was, once the older ones are in.
  const ever = IS_LIVE && !PRACTICE_RUN
  const loading = ever && !before && market.paidOutSol > 0
  const show = paid.length === 0 && !loading ? 'latest' : every ? 'latest' : 'paid'
  const tab = 'min-h-11 rounded-md px-3 sm:min-h-9'
  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        {(paid.length > 0 || loading) && (
          <div role="group" aria-label="Which rounds" className="mb-5 inline-flex rounded-lg border border-line p-0.5 text-sm">
            <button type="button" aria-pressed={show === 'paid'} onClick={() => setEvery(false)} className={`${tab} ${show === 'paid' ? 'bg-ink font-semibold text-abyss' : 'text-ink-2 hover:text-ink'}`}>
              {PRACTICE_RUN ? 'Would have paid' : 'Paid'}
            </button>
            <button type="button" aria-pressed={show === 'latest'} onClick={() => setEvery(true)} className={`${tab} ${show === 'latest' ? 'bg-ink font-semibold text-abyss' : 'text-ink-2 hover:text-ink'}`}>
              Latest rounds
            </button>
          </div>
        )}
        {show === 'paid' && loading ? <div className="h-96 animate-pulse rounded-2xl bg-deep/60" /> : <PayoutList market={market} rounds={show === 'paid' ? paid : undefined} detailed slug={slug} />}
      </div>
      <aside className="text-sm text-ink-3">
        <p>
          <span className="font-mono text-2xl text-ink">{loading ? '–' : `${paid.length}${before?.all === false ? '+' : ''}`}</span> of {ever ? `${settledRounds(market)} rounds so far` : `the last ${market.results.length} rounds`}{' '}
          {PRACTICE_RUN ? 'would have paid' : 'paid'} out. A round with nobody qualifying rolls its whole pot into the next. A paid round also keeps any share above what its winner is down.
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
  const before = usePaidBefore(slug)
  const prices = usePrices(slug, listing?.market ?? null)
  const money = useMoney()
  if (!listing) return <Loading />
  const { market } = listing
  const ranked = market.ranked().filter(r => r.holder.balance > 0)
  const counts = market.counts ?? {
    qualify: ranked.filter(r => r.verdict.eligible).length,
    holding: ranked.filter(r => r.verdict.checks.find(c => !c.ok)?.id === 'held').length,
    profit: ranked.filter(r => (r.verdict.drawdownPct ?? 0) > 0).length,
  }
  // The counts cover every holder, and the list only the top of the board. One can be both in the hold and in profit.
  const standing = Math.max(1, market.holderCount ?? ranked.length, counts.qualify + counts.holding + counts.profit)
  const paidOnes = paidRounds(market, before)
  const paid = paidOnes.flatMap(r => r.winners)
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

  // With every payout in, the numbers cover them all. Until then, and in a practice run, only the latest rounds.
  const last = before?.all && !PRACTICE_RUN ? 0 : onlyLast(market)
  const span = last > 0 ? `In the last ${last} rounds` : undefined
  const wallets = PRACTICE_RUN ? byWallet.size : (market.paidWallets ?? byWallet.size)
  const hero: [string, string, string][] = [
    [
      PRACTICE_RUN ? 'Would have paid holders' : 'Paid to holders',
      money.fmt(market.paidOutSol),
      IS_LIVE && !PRACTICE_RUN ? `to ${wallets} ${wallets === 1 ? 'wallet' : 'wallets'}` : `across ${paid.length} ${PRACTICE_RUN ? 'practice' : 'winner'} payouts`,
    ],
    ['Rounds settled', String(settledRounds(market)), `${paidOnes.length}${last > 0 ? ` of the last ${last}` : ''} ${PRACTICE_RUN ? 'would have paid' : 'paid'} someone; the rest carried over`],
    ['Avg winner vs its buy', pct(avgDrawdown), `how far down winners were when paid${last > 0 ? `, last ${last} rounds` : ''}`],
  ]
  const spread: [string, string, string?][] = [
    [PRACTICE_RUN ? 'Wallets picked' : 'Wallets ever paid', String(wallets)],
    ['Top wallet\u2019s share', topShare == null ? '\u2013' : `${topShare.toFixed(0)}%`, `${span ? `${span}. ` : ''}Over about 50% across 5+ payouts is a warning sign.`],
    [PRACTICE_RUN ? 'Picked more than once' : 'Paid more than once', String(repeat), span],
    ['Winner payouts', String(paid.length), span],
  ]
  const marketTiles: [string, string][] = [
    ['Volume', money.fmt(market.volumeSol)],
    [PRACTICE_RUN ? 'To buy and burn' : 'To burn $WICK', money.fmt(market.burnSpentSol + market.burnOwedSol)],
    ['Since launch', pct(change)],
    ['Market cap', money.fmt(marketCap(market))],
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
          {prices.whole ? 'Price since launch' : 'Price, last 6 hours'}
        </h2>
        <Sparkline prices={thin(prices.points, 1200)} points={2000} className="mt-4 h-56 w-full" />
      </section>
      <section aria-labelledby="mix-heading">
        <h2 id="mix-heading" className="font-mono text-[11px] tracking-wider text-ink-3 uppercase">
          Where holders stand right now
        </h2>
        <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-line">
          <span className="bg-mint" style={{ width: `${(counts.qualify / standing) * 100}%` }} />
          <span className="bg-amber" style={{ width: `${(counts.holding / standing) * 100}%` }} />
          <span className="bg-ink-3/50" style={{ width: `${(counts.profit / standing) * 100}%` }} />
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
