'use client'

import Link from 'next/link'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { ShareX } from '@/components/site/ShareX'
import { BAGHOLDER } from '@/components/site/Bagholder'
import { shortAddress, sol } from '@/lib/format'
import { times } from '@/lib/paid-wallet'
import { NAMES, YEAR, because, coil, numbers, spell, wrappedPost, type CoinYear, type WalletYear, type Wrapped } from '@/lib/wrapped'
import { LOOK, crowdArt, fireArt, kindArt, lockedArt, payoutsArt } from '@/lib/wrapped-art'
import { Bow } from './Bow'
import type { Slide } from './Story'
import './art.css'

const K = '#18181a'
const C = '#ebe0ca'
const V = '#9548e4'
const V2 = '#6f2cb5'

const whole = (n: number) => Math.round(n).toLocaleString('en-US')
const wallets = (n: number) => `${whole(n)} ${n === 1 ? 'wallet' : 'wallets'}`
const DAY = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' })
const HOUR = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
/** In the visitor's own time. "December 23, 5:02 am" */
const when = (at: number) => `${DAY.format(at)}, ${HOUR.format(at).toLowerCase()}`

const Art = ({ svg, box = '0 0 200 200', className = '' }: { svg: string; box?: string; className?: string }) => (
  // Our own drawings (lib/wrapped-art.ts), written as text so the share card can use them too.
  <svg viewBox={box} preserveAspectRatio={className === 'wr-floor' ? 'xMidYMax' : undefined} className={`wr-art ${className}`} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />
)

/** A number that runs up to where it belongs. */
function Count({ to, as = whole }: { to: number; as?: (n: number) => string }) {
  const [share, setShare] = useState(0)
  useEffect(() => {
    let raf = 0
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 1100
    let from = 0
    const step = (t: number) => {
      from ||= t
      const k = Math.min(1, (t - from) / ms)
      setShare(1 - (1 - k) ** 4)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <span className="tabular">
      <span aria-hidden>{as(to * share)}</span>
      <span className="sr-only">{as(to)}</span>
    </span>
  )
}

/** Lines that land one after another. */
const Say = ({ children, i = 0, className = '' }: { children: ReactNode; i?: number; className?: string }) => (
  <p className={`wr-say ${className}`} style={{ '--i': i } as CSSProperties}>
    {children}
  </p>
)

function Rope({ ms }: { ms: number }) {
  const { d, width } = coil(ms)
  return (
    <svg viewBox="0 0 100 100" className="wr-art wr-rope" aria-hidden>
      <mask id="wr-laid" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        <path d={d} pathLength={1} className="wr-lay" stroke="#fff" strokeWidth={width + 3} />
      </mask>
      <g mask="url(#wr-laid)" fill="none" strokeLinejoin="round">
        <path d={d} stroke={K} strokeWidth={width + 1.6} />
        <path d={d} stroke="#ffbd4a" strokeWidth={width} />
        <path d={d} stroke={K} strokeWidth={width} strokeDasharray={`${(width * 0.14).toFixed(2)} ${(width * 0.62).toFixed(2)}`} />
      </g>
      <g className="wr-tip" style={{ offsetPath: `path("${d}")` }}>
        <path d="M0 0C-9-2-13-11-8-20C-6-15-3-15-3-19C-5-27 0-34 5-39C4-30 13-24 12-11C12-4 7 0 0 0Z" transform="scale(.46) translate(0 4)" fill="#ec4a57" stroke={K} strokeWidth={2} />
        <path d="M1-2C-4-3-5-9-2-14C0-11 2-13 2-19C7-13 8-8 6-4C5-2 3-2 1-2Z" transform="scale(.46) translate(0 4)" fill={C} />
      </g>
    </svg>
  )
}

const BOX = { w: 440, h: 400, pad: 40 }

/** The coin's price as a hill he walks over. Pale until the wallet got in; a dot for each buy. */
function Hill({ coin, wallet }: { coin: CoinYear; wallet: WalletYear | null }) {
  const span = Math.max(1, coin.line[coin.line.length - 1]?.[0] ?? 1)
  const prices = coin.line.map(p => p[1])
  const [lo, hi] = [Math.min(...prices), Math.max(...prices)]
  const x = (s: number) => (Math.min(span, Math.max(0, s)) / span) * (BOX.w - 44)
  const y = (p: number) => BOX.h - BOX.pad - ((p - lo) / (hi - lo || 1)) * (BOX.h - BOX.pad - 84)
  /** The price at that second. */
  const on = (s: number) => {
    const i = coin.line.findIndex(p => p[0] >= s)
    if (i < 0) return prices[prices.length - 1]
    if (i === 0) return prices[0]
    const [[s0, p0], [s1, p1]] = [coin.line[i - 1], coin.line[i]]
    return p0 + ((p1 - p0) * (s - s0)) / (s1 - s0 || 1)
  }
  const path = (points: readonly (readonly [number, number])[]) => points.map(([s, p], i) => `${i ? 'L' : 'M'}${x(s).toFixed(1)} ${y(p).toFixed(1)}`).join('')
  const from = wallet ? (wallet.since - coin.since) / 1000 : 0
  const to = wallet && !wallet.held ? from + wallet.heldMs / 1000 : span
  const mine = [[from, on(from)] as const, ...coin.line.filter(p => p[0] > from && p[0] < to), [to, on(to)] as const]
  const d = path(mine)
  const seen = (s: number) => Math.min(1, Math.max(0, (s - from) / (to - from || 1)))
  const area = `${d}L${x(to).toFixed(1)} ${BOX.h}L${x(from).toFixed(1)} ${BOX.h}Z`
  const top = coin.high
  return (
    <svg viewBox={`0 0 ${BOX.w} ${BOX.h}`} className="wr-art wr-hill" aria-hidden>
      <path d={path(coin.line)} fill="none" stroke={C} strokeOpacity={0.28} strokeWidth={3} strokeLinejoin="round" />
      <path d={area} className="wr-ground" fill={V2} />
      <path d={d} pathLength={1} className="wr-lay" fill="none" stroke={C} strokeWidth={5} strokeLinejoin="round" />
      {!wallet && top && (
        <g className="wr-dot" style={{ '--at': seen((top.at - coin.since) / 1000) } as CSSProperties}>
          <path d={`M${x((top.at - coin.since) / 1000).toFixed(1)} ${(y(top.price) - 4).toFixed(1)}v-46`} stroke={C} strokeWidth={3} />
          <path d={`M${x((top.at - coin.since) / 1000).toFixed(1)} ${(y(top.price) - 50).toFixed(1)}l26 9l-26 9Z`} fill="#ec4a57" />
        </g>
      )}
      {wallet?.marks.map((at, i) => {
        const s = (at - coin.since) / 1000
        return <circle key={i} cx={x(s)} cy={y(on(s))} r={8} fill="#30d158" stroke={K} strokeWidth={3.5} className="wr-dot" style={{ '--at': seen(s) } as CSSProperties} />
      })}
      <g className="wr-walker" style={{ offsetPath: `path("${d}")` }}>
        <path d={BAGHOLDER} transform="scale(.48) translate(-48 -170)" fill="#ffbd4a" stroke={K} strokeWidth={7} paintOrder="stroke" fillRule="evenodd" />
      </g>
    </svg>
  )
}

/** The first page: the present, and the match. */
export function coverOf(title: ReactNode, sub: string, light: () => void, lit: boolean): Slide {
  return {
    key: 'cover',
    bg: V,
    fg: C,
    label: sub,
    body: (
      <div className="wr-cover">
        <h2 className="wr-year display">
          {String(YEAR)
            .split('')
            .map((c, i) => (
              <span key={i} style={{ '--i': i } as CSSProperties}>
                {c}
              </span>
            ))}
        </h2>
        <div className="wr-gift" aria-hidden>
          <svg className="wr-shards" viewBox="-50 -50 100 100">
            {Array.from({ length: 12 }, (_, i) => (
              <path key={i} d={`M-2.400-${28 + (i % 2) * 5}L2.400-${28 + (i % 2) * 5}L0-${41 + (i % 3) * 4}Z`} transform={`rotate(${i * 30})`} fill={C} />
            ))}
          </svg>
          <span className="wr-flame" />
          {/* eslint-disable-next-line @next/next/no-img-element -- the poster's own cut-out, 30 KB, already used by the opening */}
          <img src="/brand/intro-stick.webp" alt="" width={232} height={1088} />
          <Bow className="wr-bow" />
        </div>
        <p className="wr-title display">{title}</p>
        <button type="button" className="wr-light" onClick={light} disabled={lit}>
          Light it
        </button>
      </div>
    ),
  }
}

/** A wallet's year. `mine`: it is the visitor's own, so it is spoken to. */
export function walletSlides(data: Wrapped, w: WalletYear, mine: boolean): Slide[] {
  const { coin } = data
  const t = `$${coin.ticker}`
  const [you, your] = mine ? ['You', 'your'] : ['This wallet', 'its']
  const say = (a: string, b: string) => (mine ? a : b)
  const look = LOOK[w.kind]
  const crowd = crowdArt(coin.holders, coin.neverSold, w.place)
  const gone = w.since + w.heldMs

  const slides: Slide[] = [
    {
      key: 'time',
      bg: C,
      fg: K,
      label: 'how long it was held',
      body: (
        <div className="wr-body">
          <Say className="wr-small">The first buy was on {when(w.since)}.</Say>
          <Rope ms={w.heldMs} />
          <Say i={5} className="wr-mid display">
            {w.held ? say('You’ve held for', 'It has held for') : `${you} held for`} {spell(w.heldMs)}.
          </Say>
          <Say i={8} className="wr-small">
            {w.rounds === 0 ? 'Not one round has ended in that time.' : `${whole(w.rounds)} ${w.rounds === 1 ? 'round' : 'rounds'} ended in that time.`} Every turn of the rope is a day.
          </Say>
        </div>
      ),
    },
    {
      key: 'hill',
      bg: K,
      fg: C,
      label: 'the price, and every buy on it',
      ms: 7500,
      body: (
        <div className="wr-body">
          {w.drop != null && w.drop >= 1 ? (
            <>
              <Say className="wr-small">The deepest drop {say('you', 'it')} sat through</Say>
              <Say i={1} className="wr-huge display wr-red">
                −<Count to={w.drop} />%
              </Say>
            </>
          ) : (
            <Say className="wr-mid display">Not a single drop to sit through. That’s new here.</Say>
          )}
          <Hill coin={coin} wallet={w} />
          <Say i={12} className="wr-small">
            {w.buys === 1 ? 'One buy: the green dot.' : `${whole(w.buys)} buys, each a green dot.`} {w.held ? say('You’re still walking.', 'It’s still walking.') : `${you} got off on ${DAY.format(gone)}.`}
          </Say>
        </div>
      ),
    },
    {
      key: 'crowd',
      bg: V2,
      fg: C,
      label: 'everybody who holds, and who never sold',
      body: (
        <div className="wr-body">
          <Say className="wr-small">
            {whole(coin.neverSold)} of {whole(coin.holders)} holders never sold a single {t}.
          </Say>
          <Say i={1} className="wr-big display">
            {w.place ? (
              <>
                {say('You’re', 'This one is')} <span className="wr-amber">#{w.place}.</span>
              </>
            ) : w.held ? (
              say('You didn’t either.', 'Nor did this one.')
            ) : (
              'They’re still standing.'
            )}
          </Say>
          <Art svg={crowd.svg} box={crowd.box} className="wr-crowd" />
          <Say i={9} className="wr-small">
            {w.place
              ? `Counted by how long they’ve held. ${say('That’s you', 'It’s the one')} in amber.`
              : w.held
                ? 'The bag is only too small for the list.'
                : w.kind === 'traveler'
                  ? `${say('Your', 'Its')} bag left for another wallet on ${DAY.format(gone)}.`
                  : `${you} sold on ${DAY.format(gone)}. It happens.`}
            {crowd.each > 1 && ` Each figure is ${crowd.each} holders.`}
          </Say>
        </div>
      ),
    },
    potSlide(coin, w, say),
    {
      key: 'kind',
      ...look,
      label: NAMES[w.kind],
      body: (
        <div className="wr-body wr-last">
          <Say className="wr-small">{mine ? 'Your year on' : `${shortAddress(w.wallet)}’s year on`} Wicked</Say>
          <Art svg={kindArt(w.kind)} className="wr-kind" />
          <Say i={3} className="wr-kindname display">
            {NAMES[w.kind]}
          </Say>
          <Say i={5} className="wr-small">
            {because(w, coin.ticker)}
          </Say>
          <dl className="wr-nums">
            {numbers(w).map(x => (
              <div key={x.what}>
                <dt>{x.what}</dt>
                <dd className="display tabular">{x.n}</dd>
              </div>
            ))}
          </dl>
          <ShareX text={wrappedPost(data, mine ? null : shortAddress(w.wallet))} url={`${location.origin}/wrapped/${w.wallet}`} picture={`/wrapped/${w.wallet}/opengraph-image`} className="wr-button">
            Share {your} {YEAR} on X ↗
          </ShareX>
        </div>
      ),
    },
  ]
  return slides
}

function potSlide(coin: CoinYear, w: WalletYear, say: (a: string, b: string) => string): Slide {
  if (w.paid) {
    const { paid } = w
    return {
      key: 'pot',
      bg: '#30d158',
      fg: K,
      label: 'what the pot paid it',
      body: (
        <div className="wr-body">
          <Say className="wr-small">The pot paid {say('you', 'it')}</Say>
          <Say i={1} className="wr-huge display">
            +<Count to={paid.sol} as={n => sol(n, paid.sol >= 1 ? 2 : 3)} />
          </Say>
          <Say i={2} className="wr-mid display">
            SOL
          </Say>
          <Art svg={payoutsArt(paid.amounts)} box="0 -6 200 126" className="wr-floor" />
          <Say i={10} className="wr-small">
            {paid.times === 1 ? 'In one payout.' : `In ${paid.times} payouts, a stick for each.`} That’s #{paid.place} of {wallets(paid.wallets)} it paid.
          </Say>
        </div>
      ),
    }
  }
  if (w.line) {
    return {
      key: 'pot',
      bg: '#ffbd4a',
      fg: K,
      label: 'its place in line',
      body: (
        <div className="wr-body">
          <Say className="wr-small">When the pot pays next, the deepest get paid first.</Say>
          <Say i={1} className="wr-big display">
            {say('You’re', 'It’s')} #{w.line} in line.
          </Say>
          <Art svg={lockedArt(coin.paused)} box="0 0 200 150" className="wr-floor" />
          <Say i={8} className="wr-small">
            {sol(coin.pot)} SOL in the pot. {coin.paused ? 'Payouts are paused until a new all-time high.' : 'It pays up to 10 holders at a time.'}
          </Say>
        </div>
      ),
    }
  }
  return {
    ...coinPot(coin),
    body: (
      <div className="wr-body">
        <CoinPot coin={coin} />
        <Say i={10} className="wr-small">
          To {wallets(coin.paid.wallets)} that were down and hadn’t sold. {w.held && `None of it to ${say('you', 'this one')} yet.`}
        </Say>
      </div>
    ),
  }
}

const CoinPot = ({ coin }: { coin: CoinYear }) => (
  <>
    <Say className="wr-small">The pot paid out</Say>
    <Say i={1} className="wr-huge display">
      <Count to={coin.paid.sol} as={n => sol(n, 2)} />
    </Say>
    <Say i={2} className="wr-mid display">
      SOL
    </Say>
    <Art svg={payoutsArt(coin.paid.amounts)} box="0 -6 200 126" className="wr-floor" />
  </>
)
const coinPot = (coin: CoinYear): Slide => ({
  key: 'pot',
  bg: '#30d158',
  fg: K,
  label: 'what the pot paid out',
  body: (
    <div className="wr-body">
      <CoinPot coin={coin} />
      <Say i={10} className="wr-small">
        {times(coin.paid.times).replace(/^./, c => c.toUpperCase())}, to {wallets(coin.paid.wallets)} that were down and hadn’t sold. A stick for each payout.
      </Say>
    </div>
  ),
})

/** The coin's own year. It ends by asking for a wallet. */
export function coinSlides(data: Wrapped, ask: boolean): Slide[] {
  const { coin } = data
  const t = `$${coin.ticker}`
  const crowd = crowdArt(coin.holders, coin.neverSold, null)
  return [
    {
      key: 'time',
      bg: C,
      fg: K,
      label: 'how long it has been trading',
      body: (
        <div className="wr-body">
          <Say className="wr-small">
            {t} was lit on {when(coin.since)}.
          </Say>
          <Rope ms={coin.until - coin.since} />
          <Say i={5} className="wr-mid display">
            It has been burning for {spell(coin.until - coin.since)}.
          </Say>
          <Say i={8} className="wr-small">
            {whole(coin.rounds)} rounds have ended. Every turn of the rope is a day.
          </Say>
        </div>
      ),
    },
    {
      key: 'hill',
      bg: K,
      fg: C,
      label: 'its price, and how much was traded',
      ms: 7500,
      body: (
        <div className="wr-body">
          <Say className="wr-small">You all traded</Say>
          <Say i={1} className="wr-huge display">
            <Count to={coin.volumeSol} />
          </Say>
          <Say i={2} className="wr-mid display">
            SOL of it
          </Say>
          <Hill coin={coin} wallet={null} />
          {coin.high && (
            <Say i={12} className="wr-small">
              The flag is the all-time high, on {when(coin.high.at)}.{coin.paused && ' A new one opens the pot.'}
            </Say>
          )}
        </div>
      ),
    },
    {
      key: 'crowd',
      bg: V2,
      fg: C,
      label: 'everybody who holds, and who never sold',
      body: (
        <div className="wr-body">
          <Say className="wr-small">Of its {whole(coin.holders)} holders</Say>
          <Say i={1} className="wr-big display">
            {whole(coin.neverSold)} never sold.
          </Say>
          <Art svg={crowd.svg} box={crowd.box} className="wr-crowd" />
          <Say i={9} className="wr-small">
            Not one token. They’re the ones standing out.{crowd.each > 1 && ` Each figure is ${crowd.each} holders.`}
          </Say>
        </div>
      ),
    },
    ...(coin.paid.times > 0 ? [coinPot(coin)] : []),
    ...(coin.burned.tokens > 0
      ? [
          {
            key: 'burn',
            bg: '#ec4a57',
            fg: K,
            label: 'what was burned',
            body: (
              <div className="wr-body">
                <Say className="wr-small">Bought back with the fees, then burned</Say>
                <Say i={1} className="wr-burned display">
                  <Count to={coin.burned.tokens} />
                </Say>
                <Say i={2} className="wr-mid display">
                  {t}
                </Say>
                <div className="wr-furnace" aria-hidden>
                  {Array.from({ length: 14 }, (_, i) => (
                    // eslint-disable-next-line @next/next/no-img-element -- the brand's small mark, already on every page
                    <img key={i} src="/brand/mark.png" alt="" width={44} height={44} style={{ '--i': i, left: `${6 + ((i * 37) % 80)}%` } as CSSProperties} />
                  ))}
                  <Art svg={fireArt()} box="0 0 200 92" />
                </div>
                <Say i={8} className="wr-small wr-onfire">
                  In {coin.burned.times} {coin.burned.times === 1 ? 'go' : 'goes'}. Nobody will ever hold them again.
                </Say>
              </div>
            ),
          } satisfies Slide,
        ]
      : []),
    {
      key: 'yours',
      bg: K,
      fg: C,
      label: 'now yours',
      body: (
        <div className="wr-body wr-last">
          <Say className="wr-big display">That was everybody’s. What was yours?</Say>
          <div className="wr-kinds" aria-hidden>
            {(['top', 'comeback', 'statue', 'stacker', 'juggler', 'regular'] as const).map((k, i) => (
              <span key={k} style={{ background: LOOK[k].bg, '--i': i } as CSSProperties}>
                <Art svg={kindArt(k)} />
              </span>
            ))}
          </div>
          {ask ? (
            // The field is next to the story, or right under it on a phone.
            <button type="button" className="wr-button wr-violet" onClick={() => document.getElementById('my-wallet')?.focus()}>
              Put in your wallet
            </button>
          ) : (
            <Link href="/wrapped" className="wr-button wr-violet">
              See yours
            </Link>
          )}
          <ShareX text={wrappedPost({ coin, wallet: null }, null)} url={`${location.origin}/wrapped`} picture="/wrapped/opengraph-image" className="wr-button wr-plain">
            Share {t}’s {YEAR} on X ↗
          </ShareX>
        </div>
      ),
    },
  ]
}
