'use client'

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CoinArt } from '@/components/site/CoinArt'
import { useMoney } from '@/components/site/Money'
import { Padlock } from '@/components/token/Padlock'
import { Roll } from '@/components/site/Roll'
import { usePracticeFinish } from '@/components/site/use-practice-finish'
import { markets, useFastFeed, useListing } from '@/data/hooks'
import { lastPaidOf, marketCap, type MarketView, type RoundResult, type TradeMark } from '@/data/view'
import { winners } from '@/engine/ranking'
import { ART } from '@/lib/brand'
import { ago, clock, depth, shortAddress } from '@/lib/format'
import { money } from '@/lib/money'
import { newTrades } from '@/lib/new-trades'
import { COINS, shouts, type Look } from '@/lib/overlay'
import { potFill, potPace } from '@/lib/pot-fill'
import { potStep, type PotMark } from '@/lib/pot-step'
import { isPractice } from '@/lib/practice-finish'
import { FULL_MS, newMemory, roundView, viewKey, type RoundView } from '@/lib/round-show'
import { roundMs } from '@/live/clock'
import { IS_LIVE, PAYOUT_WALLET } from '@/live/public'
import './overlay.css'

type Fmt = (sol: number) => string

const TURN_MS = 9_000
const SHOUT_MS = 4_500
/** Without an answer from the server for this long, what is on screen may be wrong, and says so. */
const STALE_MS = 2 * 60_000
/** How long a new high that opened the pot is news. */
const OPENED_MS = 15 * 60_000
const STICKS = 10
const TOP = 3

const marketOf = (slug: string) => markets.current().listing(slug)?.market ?? null

/**
 * A coin's round on somebody's stream. See-through but for its own panel, and
 * sized in parts of its box, so it is sharp at any size OBS gives it. Every
 * number is the site's own live one. `replay` plays the last payout again each
 * time it goes up, and says that it is a replay. With `href`, all of it is a link.
 */
export function Overlay({ slug, look, inSol = false, replay = 0, href }: { slug: string; look: Look; inSol?: boolean; replay?: number; href?: string }) {
  useFastFeed()
  const listing = useListing(slug)
  const { rate } = useMoney()
  const view = useRoundView(slug)
  const again = useReplay(slug, replay)
  const buy = useShouts(slug)
  const fmt: Fmt = n => money(n, inSol ? 'sol' : 'usd', rate)

  // Nothing yet: the stream shows through.
  if (!listing) return <div className={`ov ov-${look}`} />
  const { token, market } = listing
  const paid = again ?? (view?.kind === 'paid' && view.full ? view.result : null)
  const last = view?.kind === 'last' ? view : null
  const ticker = `$${token.ticker}`
  return (
    <div className={`ov ov-${look}`} data-calm={(!view && !paid) || undefined}>
      <div className="ov-panel">
        <Fuse left={market.displayMsLeft / roundMs(market.rules.roundMinutes)} hot={last != null} />
        <div className="ov-coin">
          <span className="ov-art">
            <CoinArt token={token} size={96} />
          </span>
          <span className="min-w-0">
            <strong className="ov-ticker" style={{ '--long': Math.max(1, ticker.length / 6) } as CSSProperties}>
              {ticker}
            </strong>
            <span className="ov-small">{IS_LIVE ? `Round ${market.round}` : 'Demo, not real'}</span>
          </span>
        </div>
        <div className="ov-clock" data-hot={last != null || undefined}>
          <span className="ov-small">{last ? 'Last minute' : 'Round ends in'}</span>
          {last && last.secs <= 10 ? (
            // Printed like the poster, each second a new sheet.
            <span key={last.secs} className="ov-plates">
              <i>{last.secs}</i>
              <i>{last.secs}</i>
              <i>{last.secs}</i>
            </span>
          ) : (
            <span className="ov-time">{clock(market.displayMsLeft)}</span>
          )}
        </div>
        <Pot market={market} fmt={fmt} />
        <Stage slug={slug} ticker={ticker} market={market} view={view} buy={buy} fmt={fmt} />
        <span className="ov-site">
          {/* eslint-disable-next-line @next/next/no-img-element -- shown at a size the stream decides */}
          <img src={ART.mark} alt="" />
          gotwicked.fun
        </span>
      </div>
      {paid && <Blast key={`${paid.round}:${again ? replay : 'live'}`} result={paid} fmt={fmt} ticker={ticker} replay={again != null} />}
      {href && <a href={href} target="_blank" rel="noopener" aria-label={`The ${ticker} pot on gotwicked.fun`} className="ov-link" />}
    </div>
  )
}

/** Where the round is, for the overlay: nobody follows a wallet here, and nothing is ever closed. */
function useRoundView(slug: string): RoundView | null {
  const [view, setView] = useState<RoundView | null>(null)
  useEffect(() => {
    const memory = newMemory()
    let shown = ''
    return markets.subscribe(() => {
      const market = marketOf(slug)
      const next = market ? roundView(market, memory, false, null) : null
      if (viewKey(next) === shown) return
      shown = viewKey(next)
      setView(next)
    })
  }, [slug])
  return view
}

/** The last payout, for as long as its scene takes, each time `replay` goes up. */
function useReplay(slug: string, replay: number): RoundResult | null {
  const [result, setResult] = useState<RoundResult | null>(null)
  useEffect(() => {
    if (!replay) return
    let timer = setTimeout(function play() {
      const market = marketOf(slug)
      const found = market && lastPaidOf(market)
      if (!found) {
        timer = setTimeout(play, 500)
        return
      }
      setResult(found)
      timer = setTimeout(() => setResult(null), FULL_MS)
    }, 0)
    return () => {
      clearTimeout(timer)
      setResult(null)
    }
  }, [slug, replay])
  return result
}

/** Buys as they come in, one at a time. */
function useShouts(slug: string): TradeMark | null {
  const [shown, setShown] = useState<TradeMark | null>(null)
  useEffect(() => {
    let read: readonly TradeMark[] | null = null
    let waiting: TradeMark[] = []
    let timer: ReturnType<typeof setTimeout> | null = null
    const next = () => {
      const buy = waiting.shift() ?? null
      setShown(buy)
      timer = buy ? setTimeout(next, SHOUT_MS) : null
    }
    const stop = markets.subscribe(() => {
      const market = marketOf(slug)
      if (!market || market.trades === read) return
      const fresh = newTrades(read && new Set(read.map(t => t.id)), market.trades)
      read = market.trades
      waiting = shouts(waiting, fresh, market.now, PAYOUT_WALLET)
      if (!timer && waiting.length > 0) next()
    })
    return () => {
      stop()
      if (timer) clearTimeout(timer)
    }
  }, [slug])
  return shown
}

/** The round's clock as the poster's fuse, along the top of the panel. */
function Fuse({ left, hot }: { left: number; hot: boolean }) {
  const at = { transform: `translateX(${(1 - Math.min(1, Math.max(0, left))) * 100}%)` }
  return (
    <span aria-hidden className={`ov-fuse ${hot ? 'hot' : ''}`}>
      <span className="ov-lane">
        <span className="ov-rope" style={at} />
      </span>
      <span className="ov-ride" style={at}>
        <span className="ov-flame" />
      </span>
    </span>
  )
}

function Pot({ market, fmt }: { market: MarketView; fmt: Fmt }) {
  const f = potFill(market)
  const share = f?.share ?? 1
  const locked = market.holdsBack === 'high'
  // A pot only pays when somebody is in line for it.
  const pays = !market.holdsBack && winners(market.ranked(), market.rules).length > 0
  const slip = useRef<HTMLSpanElement>(null)
  const mark = useRef<PotMark | null>(null)
  const { pot, round } = market
  useEffect(() => {
    const step = potStep(mark.current, { round, sol: pot, at: Date.now() })
    mark.current = step.mark
    if (!step.came || !slip.current) return
    slip.current.textContent = `+${fmt(step.came)}`
    const rest = 'rotate(-3deg)'
    slip.current.animate(
      [
        { opacity: 1, transform: `translateY(40%) scale(0.6) ${rest}`, easing: 'cubic-bezier(0.2, 1.6, 0.4, 1)' },
        { opacity: 1, transform: rest, offset: 0.08 },
        { opacity: 1, transform: rest, offset: 0.9, easing: 'ease-in' },
        { opacity: 0, transform: `translateY(-60%) ${rest}` },
      ],
      { duration: 3_000 },
    )
  })
  return (
    <div className={`ov-pot ${f?.full && !locked ? 'full' : ''}`}>
      <span aria-hidden className="ov-sticks">
        {Array.from({ length: STICKS }, (_, i) => (
          <span key={i} className="ov-stick">
            <i style={{ transform: `translateY(${(1 - Math.min(1, Math.max(0, share * STICKS - i))) * 100}%)` }} />
          </span>
        ))}
        <span className="ov-strap" />
        {(locked || market.openedAt != null) && <Padlock className={locked ? 'ov-lock' : 'ov-lock off'} />}
      </span>
      <span className="ov-money">
        <span className="ov-small">In the pot{f && !f.full && `, ${Math.floor(f.share * 100)}% full`}</span>
        <span className="ov-sum">
          <span className="sr-only">{fmt(pot)}</span>
          <Roll text={fmt(pot)} />
          <span ref={slip} aria-hidden className="ov-slip" />
        </span>
        <span className="ov-small">{locked ? 'locked until a new high' : f && !f.full ? `pays from ${fmt(f.needs)}` : !pays ? `${f ? 'full, ' : ''}nobody in line yet` : f ? 'full: pays at 0:00' : 'paid out at 0:00'}</span>
      </span>
    </div>
  )
}

/** The part that talks: how the round is going, a buy that just came in, or else one fact after another. */
function Stage({ slug, ticker, market, view, buy, fmt }: { slug: string; ticker: string; market: MarketView; view: RoundView | null; buy: TradeMark | null; fmt: Fmt }) {
  const over = view?.kind === 'nobody' ? view.result : null
  const finish = usePracticeFinish(over && isPractice(over) ? `/t/${slug}/payouts/${over.round}/receipt` : null)
  const turn = Math.floor(market.now / TURN_MS)

  let key: string
  let show: ReactNode
  let tone = ''
  if (view?.kind === 'check') {
    key = `check:${view.round}:${view.sig != null}`
    show = <Say small={`Round ${view.round} is over`} big={view.sig ? 'Sent. Solana is confirming it' : 'Checking who gets paid'} />
  } else if (view?.kind === 'paid') {
    const { winners: won, round } = view.result
    key = `paid:${round}`
    tone = 'mint'
    show = <Say small={`Round ${round} paid`} big={`${fmt(won.reduce((s, w) => s + w.sol, 0))} to ${won.length} ${won.length === 1 ? 'holder' : 'holders'}`} />
  } else if (over && finish) {
    key = `finish:${over.round}`
    show = <Line small="Nothing sent. A full pot would have paid" rows={finish.places.slice(0, TOP).map(p => ({ wallet: p.wallet, what: fmt(p.sol) }))} dry />
  } else if (over) {
    key = `over:${over.round}`
    show = <Say small={`Round ${over.round} rolls over`} big={`All ${fmt(over.potBefore)} stays in the pot`} />
  } else if (buy) {
    key = `buy:${buy.id}`
    tone = 'mint buy'
    show = <Say small={`${ticker} buy`} big={`${shortAddress(buy.wallet!)} bought ${fmt(buy.sol)}`} />
  } else if ('snap' in market && market.now - (market.snap as { serverNow: number }).serverNow > STALE_MS) {
    key = 'stale'
    show = <Say small="Reconnecting" big="These numbers may be behind" />
  } else if (market.openedAt != null && market.now - market.openedAt < OPENED_MS && turn % 2 === 0) {
    key = `opened:${turn}`
    tone = 'mint buy'
    show = <Say small="New all-time high" big="The pot is open" />
  } else {
    const facts = factsOf(ticker, market, fmt)
    const n = view?.kind === 'last' ? 0 : turn % facts.length
    key = view?.kind === 'last' ? 'line' : `${turn}`
    show = facts[n]
  }
  return (
    <div className={`ov-stage ${tone}`}>
      <div key={key} className="ov-say">
        {show}
      </div>
    </div>
  )
}

/** What there is to say between the big moments. The line comes first: it is the one that changes. */
function factsOf(ticker: string, market: MarketView, fmt: Fmt): ReactNode[] {
  const line = winners(market.ranked(), market.rules)
  const paid = lastPaidOf(market)
  const total = paid ? paid.winners.reduce((s, w) => s + w.sol, 0) : 0
  const off = market.holdsBack != null
  const paused = market.holdsBack === 'high'
  const pace = off ? null : potPace(market)
  return [
    line.length > 0 && !off ? (
      <Line key="line" small="First in line right now" rows={line.slice(0, TOP).map(r => ({ wallet: r.holder.wallet, what: `${depth(r.verdict.drawdownPct ?? 0)} down` }))} />
    ) : (
      <Say key="line" small={paused ? 'Payouts are paused until' : off ? 'Payouts are switched off right now' : 'Nobody is in line right now'} big={paused ? 'A new all-time high' : off ? 'The pot keeps filling' : 'The pot rolls over and grows'} />
    ),
    paused && market.until != null && market.price < market.until && (
      <Say key="way" small={`${Math.floor((market.price / market.until) * 100)}% of the way to a new high`} big={`Opens above ${fmt(marketCap(market, market.until))}`} />
    ),
    <Say key="how" small={`Down on ${ticker} and never sold?`} big="You can get paid" />,
    pace && <Say key="pace" small={`At the pace of ${pace.over}`} big={`Full in ${pace.left}`} />,
    paid && <Say key="paid" small={`Last payout, ${ago(market.now - paid.at)}`} big={`${fmt(total)} to ${paid.winners.length} ${paid.winners.length === 1 ? 'holder' : 'holders'}`} />,
    market.paidOutSol > 0 && market.paidWallets != null && <Say key="all" small="Paid so far" big={`${fmt(market.paidOutSol)} to ${market.paidWallets} ${market.paidWallets === 1 ? 'wallet' : 'wallets'}`} />,
  ].filter(Boolean)
}

function Say({ small, big }: { small: string; big: string }) {
  return (
    <>
      <span className="ov-small">{small}</span>
      <strong className="ov-big">{big}</strong>
    </>
  )
}

function Line({ small, rows, dry = false }: { small: string; rows: { wallet: string; what: string }[]; dry?: boolean }) {
  return (
    <>
      <span className="ov-small">{small}</span>
      <span className={`ov-rows ${dry ? 'dry' : ''}`}>
        {rows.map((r, i) => (
          <span key={r.wallet} className="ov-row">
            <b>{i + 1}</b> {shortAddress(r.wallet)} <i>{r.what}</i>
          </span>
        ))}
      </span>
    </>
  )
}

/** A round that paid: the stick goes off. It leaves by itself after FULL_MS, which overlay.css knows too. */
function Blast({ result: r, fmt, ticker, replay }: { result: RoundResult; fmt: Fmt; ticker: string; replay: boolean }) {
  const total = r.winners.reduce((s, w) => s + w.sol, 0)
  const more = r.winners.length - TOP
  return (
    <div className="ov-blast" role="status">
      <span aria-hidden className="ov-burst" />
      <span aria-hidden className="ov-burst in" />
      <div className="ov-poster">
        {/* eslint-disable-next-line @next/next/no-img-element -- shown at a size the stream decides */}
        <img src={ART.paid} alt="" className="ov-boom" />
        <div className="ov-words">
          <p className="ov-head">
            {ticker} round {r.round} paid{replay && <em>Replay</em>}
          </p>
          <p className="ov-total">{fmt(total)}</p>
          <ol className="ov-won">
            {r.winners.slice(0, TOP).map((w, i) => (
              <li key={w.wallet} style={{ animationDelay: `${0.7 + i * 0.25}s` }}>
                <b>{w.place}</b>
                <span>
                  {shortAddress(w.wallet)} <i>{depth(w.drawdownPct)} down</i>
                </span>
                <strong>+{fmt(w.sol)}</strong>
              </li>
            ))}
          </ol>
          <p className="ov-note">{more > 0 ? `And ${more} more. ` : ''}In SOL, straight to {r.winners.length === 1 ? 'the wallet' : 'their wallets'}.</p>
        </div>
      </div>
      <span aria-hidden className="ov-coins">
        {COINS.map((c, i) => (
          <i key={i} style={{ '--x': c.x, '--y': c.y, '--size': c.size, animationDelay: `${0.12 + c.late}s` } as CSSProperties} />
        ))}
      </span>
    </div>
  )
}
