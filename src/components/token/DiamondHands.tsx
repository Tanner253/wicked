'use client'

import Link from 'next/link'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { useWallet } from '@/components/market/WalletCard'
import { ShareX } from '@/components/site/ShareX'
import { useHands } from '@/data/hands'
import { useListing } from '@/data/hooks'
import type { MarketView } from '@/data/view'
import { axisLabels, chartGeometry, priceAt } from '@/lib/chart'
import { lasted, shortAddress } from '@/lib/format'
import { handsFrom, worstDrop, type Drop, type Hand, type HandsBoard } from '@/lib/hands'
import { setMyWallet, useMyWallet } from '@/lib/my-wallet'
import { IS_LIVE, PRACTICE_RUN } from '@/live/public'
import { WalletForm } from './WalletForm'
import './diamond-hands.css'

const FIRST = 25
const CHART = { w: 1000, h: 200 }

const share = (part: number, whole: number) => {
  const p = whole > 0 ? (part / whole) * 100 : 0
  return p >= 10 ? `${p.toFixed(1)}%` : p >= 0.01 ? `${p.toFixed(2)}%` : '<0.01%'
}
const fell = (d: Drop | null) => (d && d.pct >= 1 ? `−${Math.round(d.pct)}%` : null)

/** Why a wallet isn't on the board, or null while that is being looked up. */
function whyNot(market: MarketView, stand: ReturnType<typeof useWallet>, least: number, ticker: string, listed: number | null): string | null {
  const h = stand.holder
  if (stand.state === 'loading') return null
  if (stand.state === 'error') return 'The lookup didn’t work. It tries again by itself.'
  if (stand.excluded || stand.program) return 'It belongs to a program, the coin’s creator or Wicked, so it’s never listed.'
  if (!h || !(h.bought > 0)) return `It has never bought $${ticker}.`
  if (h.sold) return `It sold some of its $${ticker}, and that takes a wallet off for good.`
  if (h.movedOut) return `It sent some of its $${ticker} away, and that takes a wallet off for good.`
  if (h.balance < least) return `It holds less than ${least.toLocaleString('en-US')} $${ticker}, the smallest bag that counts.`
  if (listed != null) return `It never sold. The board only has room for the ${listed} that have held longest.`
  return 'It will show up here within a minute.'
}

/** Every wallet that never sold, as unlit fuses under the price they were held through. With `wallet`, that one comes first. */
export function DiamondHands({ slug, wallet }: { slug: string; wallet?: string }) {
  const listing = useListing(slug)
  const board = useHands(slug, listing?.market ?? null)
  const mine = useMyWallet()
  if (!listing || !board) return <div className="h-[760px] animate-pulse rounded-2xl bg-deep/60" aria-busy="true" aria-label="Loading who never sold" />
  return <Board board={board} market={listing.market} slug={slug} ticker={listing.token.ticker} wallet={wallet} mine={mine} />
}

function Board({ board, market, slug, ticker, wallet, mine }: { board: HandsBoard; market: MarketView; slug: string; ticker: string; wallet?: string; mine: string | null }) {
  const about = wallet ?? mine
  const [picked, setPicked] = useState<string | null>(null)
  const [by, setBy] = useState<'time' | 'bag'>('time')
  const [all, setAll] = useState(false)
  const stand = useWallet(about, market, market.ranked())
  const now = market.now
  const { hands, prices } = board
  const from = handsFrom(hands, now)
  const place = new Map(hands.map((h, i) => [h.wallet, i + 1]))
  const hand = hands.find(h => h.wallet === about)
  const on = hands.find(h => h.wallet === picked) ?? hand ?? hands[0]
  const sorted = by === 'time' ? hands : [...hands].sort((a, b) => b.balance - a.balance)
  const rows = sorted.slice(0, all ? undefined : FIRST)
  // The one the page is about is always in sight.
  const below = hand && !rows.includes(hand) ? hand : null
  const page = `/t/${slug}/hands`
  const row = (h: Hand, i: number) => (
    <Row key={h.wallet} hand={h} n={i + 1} wait={Math.min(i, FIRST) * 28} now={now} from={from} drop={worstDrop(prices, h.since)} supply={board.supply} on={h === on} me={h.wallet === mine} href={IS_LIVE ? `${page}/${h.wallet}` : null} onPick={() => setPicked(h.wallet)} />
  )

  const isMine = about != null && about === mine
  const drop = hand ? worstDrop(prices, hand.since) : null
  const post = hand && {
    text: `${isMine ? `I bought $${ticker} ${lasted(now - hand.since)} ago and never sold a single one.` : `${shortAddress(hand.wallet)} bought $${ticker} ${lasted(now - hand.since)} ago and never sold a single one.`}${fell(drop) ? ` Sat through a ${Math.round(drop!.pct)}% drop.` : ''}`,
    url: `${page}/${hand.wallet}`,
    picture: `${page}/${hand.wallet}/opengraph-image`,
  }
  const button = 'inline-flex min-h-11 items-center justify-center rounded-lg px-5 font-semibold'
  const why = about && !hand ? whyNot(market, stand, board.minBalance, ticker, board.count > hands.length ? hands.length : null) : null

  return (
    <div>
      {wallet ? (
        <header className="grid gap-4">
          <Link href={page} className="inline-flex min-h-11 items-center justify-self-start font-mono text-xs text-accent-text hover:underline">
            ← Everybody who never sold
          </Link>
          <h1 className="display text-4xl leading-[0.95] font-semibold break-words sm:text-6xl">
            {hand ? `${isMine ? 'You' : shortAddress(wallet)} never sold.` : `${isMine ? 'You’re' : `${shortAddress(wallet)} is`} not on the board.`}
          </h1>
          {hand ? (
            <>
              <Facts
                items={[
                  ['Held for', lasted(now - hand.since)],
                  ['Place', <>#{place.get(hand.wallet)} <span className="text-ink-3">of {board.count}</span></>],
                  ...(fell(drop) ? ([['Sat through', <span key="d" className="text-red-text">{fell(drop)}</span>]] as [string, ReactNode][]) : []),
                  ['Bag', <>{share(hand.balance, board.supply)} <span className="text-ink-3">of ${ticker}</span></>],
                ]}
              />
              <p className="flex flex-wrap gap-3">
                {post && !PRACTICE_RUN && (
                  <ShareX {...post} url={location.origin + post.url} className={`${button} bg-accent text-white hover:bg-accent-2`}>
                    Share on X
                  </ShareX>
                )}
                {!isMine && (
                  <button type="button" onClick={() => setMyWallet(wallet)} className={`${button} border border-line-strong hover:border-ink-3`}>
                    This is my wallet
                  </button>
                )}
              </p>
            </>
          ) : (
            <p className="text-lg text-ink-2">{why ?? 'Looking it up…'}</p>
          )}
          <h2 className="display mt-10 text-3xl font-semibold sm:text-4xl">Everybody who never sold</h2>
        </header>
      ) : (
        <header className="grid gap-5">
          <h1 className="display text-5xl leading-[0.95] font-semibold sm:text-7xl">
            <span className="tabular">{board.count}</span> {board.count === 1 ? 'wallet' : 'wallets'} never sold.
          </h1>
          <p className="max-w-2xl text-lg text-ink-2">
            Of {board.holders} holders, these never sold or sent away a single ${ticker}. Together they hold <b className="font-semibold text-ink">{share(board.tokens, board.supply)}</b> of it. Each fuse runs from a wallet&rsquo;s first buy to now. One sale, and it&rsquo;s gone from here for good.
          </p>
          {!about ? (
            <WalletForm label="Are you on it?" />
          ) : (
            <div role="status" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-line bg-deep px-4 py-2">
              <p className="min-w-0 flex-1 basis-64">
                <span className="font-mono text-sm text-ink-3">{shortAddress(about)}</span>{' '}
                {hand ? (
                  <>
                    <b className="font-semibold text-mint">You&rsquo;re #{place.get(hand.wallet)}.</b> {lasted(now - hand.since)} and not one sold.
                  </>
                ) : (
                  <span className="text-ink-2">{why ? `You’re not on it. ${why}` : 'Looking it up…'}</span>
                )}
              </p>
              <span className="flex items-center gap-4">
                {post && IS_LIVE && !PRACTICE_RUN && (
                  <ShareX {...post} url={location.origin + post.url} className={`${button} bg-accent text-white hover:bg-accent-2`}>
                    Share on X
                  </ShareX>
                )}
                <button type="button" onClick={() => setMyWallet(null)} className="inline-flex min-h-11 items-center font-mono text-xs text-accent-text hover:underline">
                  Change
                </button>
              </span>
            </div>
          )}
        </header>
      )}

      {hands.length === 0 || !on ? (
        <p className="mt-10 border-y border-line py-6 text-ink-3">Nobody yet. Buy ${ticker} and don&rsquo;t sell, and you&rsquo;re first.</p>
      ) : (
        <section aria-label="Wallets that never sold" className="hands mt-8">
          <div className="hands-row pb-2">
            <div className="col-span-full flex gap-1 md:col-span-2 md:self-start" role="group" aria-label="Order">
              {(['time', 'bag'] as const).map(k => (
                <button key={k} type="button" aria-pressed={by === k} onClick={() => setBy(k)} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-ink-3 hover:text-ink aria-pressed:bg-haze aria-pressed:text-ink md:min-h-9">
                  {k === 'time' ? 'Longest' : 'Biggest'}
                </button>
              ))}
            </div>
            <Chart prices={prices} from={from} now={now} hand={on} drop={worstDrop(prices, on.since)} name={on.wallet === mine ? 'You' : shortAddress(on.wallet)} />
            <span className="hands-held self-end text-right text-xs text-ink-3 max-md:hidden">held for</span>
            <span className="hands-drop self-end text-right text-xs text-ink-3 max-md:hidden">sat through</span>
            <span className="hands-bag self-end text-right text-xs text-ink-3 max-md:hidden">of ${ticker}</span>
          </div>
          <ol className="divide-y divide-line border-y border-line">
            {rows.map(row)}
            {below && row(below, sorted.indexOf(below))}
          </ol>
          {sorted.length > FIRST && !all && (
            <button type="button" onClick={() => setAll(true)} className="mt-3 min-h-11 font-semibold text-accent-text hover:underline">
              Show all {sorted.length}
            </button>
          )}
          <p className="mt-3 max-w-2xl text-sm text-ink-3">
            {IS_LIVE ? 'Read from the chain, for' : 'Demo wallets, all made up, with'} bags of {board.minBalance.toLocaleString('en-US')} ${ticker} or more. &ldquo;Sat through&rdquo; is the deepest fall in the price since that wallet&rsquo;s first buy{board.count > hands.length ? `. It lists the first ${hands.length}` : ''}.
          </p>
        </section>
      )}
    </div>
  )
}

function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-4 py-2">
      {items.map(([label, value]) => (
        <div key={label} className="border-l-2 border-accent pl-4">
          <dt className="text-sm text-ink-3">{label}</dt>
          <dd className="display text-3xl font-semibold tabular">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Row({ hand, n, wait, now, from, drop, supply, on, me, href, onPick }: { hand: Hand; n: number; wait: number; now: number; from: number; drop: Drop | null; supply: number; on: boolean; me: boolean; href: string | null; onPick: () => void }) {
  const at = Math.max(0, ((hand.since - from) / (now - from)) * 100)
  const name = me ? <span className="font-sans font-semibold text-mint">You</span> : shortAddress(hand.wallet)
  return (
    <li onPointerEnter={onPick} onClick={onPick} className={`hands-row px-1 py-2 md:min-h-11 md:py-0 ${on ? 'bg-ink/[0.06]' : ''}`}>
      <span className="hands-n font-mono text-xs text-ink-3 tabular">{n}</span>
      <span className="hands-who font-mono text-sm">
        {href ? (
          <Link prefetch={false} href={href} onFocus={onPick} className="inline-flex min-h-8 items-center text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink hover:decoration-ink md:min-h-11">
            {name}
          </Link>
        ) : (
          name
        )}
      </span>
      <span className="hands-rope" style={{ '--from': `${at.toFixed(2)}%`, '--wait': `${wait}ms` } as CSSProperties} aria-hidden>
        <i />
        <b />
      </span>
      <span className="hands-held text-right font-mono text-sm whitespace-nowrap tabular">{lasted(now - hand.since)}</span>
      <span className="hands-drop font-mono text-xs text-red-text tabular md:text-right md:text-sm">
        {fell(drop) ? (
          <>
            <span className="font-sans text-ink-3 md:sr-only">sat through </span>
            {fell(drop)}
          </>
        ) : (
          <span className="text-ink-3 max-md:hidden">–</span>
        )}
      </span>
      <span className="hands-bag text-right font-mono text-xs text-ink-2 tabular md:text-sm">{share(hand.balance, supply)}</span>
    </li>
  )
}

/** The price since the first of them bought, on the same time scale as the fuses, with one wallet's buy and the worst it sat through. */
function Chart({ prices, from, now, hand, drop, name }: { prices: HandsBoard['prices']; from: number; now: number; hand: Hand; drop: Drop | null; name: string }) {
  const pad = { x: 0, top: 0.14, bottom: 0.1 }
  const inside = prices.filter(p => p.at >= from)
  if (inside.length === 0) return <span className="hands-rope" />
  const spec = { prices: inside, from, to: now, entry: null, buys: [Math.max(hand.since, inside[0].at)] }
  const g = chartGeometry(spec, CHART.w, CHART.h, pad)
  const lo = Math.min(...inside.map(p => p.price))
  const hi = Math.max(...inside.map(p => p.price))
  const span = hi - lo || hi * 0.1 || 1
  const x = (t: number) => ((t - from) / (now - from)) * 100
  const y = (p: number) => ((hi + span * pad.top - p) / (span * (1 + pad.top + pad.bottom))) * 100
  const buy = Math.max(hand.since, inside[0].at)
  const big = drop && drop.pct >= 1 ? drop : null
  const [left, mid] = axisLabels(from, now)
  return (
    <div className="max-md:col-span-full max-md:mt-5 md:[grid-area:rope]">
      <div className="hands-chart h-32 md:h-44" role="img" aria-label={`The price since the first of these buys${big ? `. ${name} sat through a fall of ${Math.round(big.pct)}%` : ''}`}>
        <svg viewBox={`0 0 ${CHART.w} ${CHART.h}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
          <path d={g.line} pathLength={1} className="hands-line" fill="none" stroke="var(--color-ink)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="hands-mark -bottom-2 w-0 border-l border-dashed border-mint" style={{ left: `${x(buy)}%`, top: `${y(priceAt(inside, buy))}%` }} />
        <span className="hands-mark -mt-1.5 -ml-1.5 size-3 rounded-full bg-mint ring-2 ring-abyss" style={{ left: `${x(buy)}%`, top: `${y(priceAt(inside, buy))}%` }} />
        <span className={`hands-mark -top-1 rounded bg-mint px-1.5 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap text-abyss ${x(buy) > 60 ? '-translate-x-full' : ''}`} style={{ left: `${x(buy)}%` }}>
          {name}
        </span>
        {big && (
          <>
            <span className="hands-mark w-2 border-y-2 border-l-2 border-red" style={{ left: `${x(big.low.at)}%`, top: `${y(big.high.price)}%`, height: `${y(big.low.price) - y(big.high.price)}%` }} />
            <span className={`hands-mark -translate-y-1/2 rounded bg-abyss px-1 font-mono text-sm font-semibold text-red-text ${x(big.low.at) > 80 ? '-ml-1 -translate-x-full' : 'ml-3'}`} style={{ left: `${x(big.low.at)}%`, top: `${(y(big.low.price) + y(big.high.price)) / 2}%` }}>
              −{Math.round(big.pct)}%
            </span>
          </>
        )}
      </div>
      <p className="hands-chart mt-3 flex justify-between font-mono text-[11px] text-ink-3" aria-hidden>
        <span>{left}</span>
        <span>{mid}</span>
        <span>now</span>
      </p>
    </div>
  )
}
