'use client'

import { useEffect, useRef, useState } from 'react'
import { BAGHOLDER } from '@/components/site/Bagholder'
import { mintOf } from '@/components/site/CoinArt'
import type { MarketView } from '@/data/view'
import type { DemoToken } from '@/demo/tokens'
import { ART } from '@/lib/brand'
import { useCoinProfile } from '@/lib/use-coin-profile'

/** A token's banner, at the 3 to 1 shape the token lists use: ours for $WICK, the coin's own, or one drawn from its price. */
export function TokenBanner({ token, market, className = '' }: { token: DemoToken; market: Pick<MarketView, 'prices'> | null; className?: string }) {
  const profile = useCoinProfile(token.platform ? null : mintOf(token))
  const src = token.platform ? ART.banner : (profile?.banner ?? null)
  const [broken, setBroken] = useState<string | null>(null)
  return (
    <div className={`aspect-3/1 overflow-hidden bg-deep ${className}`} aria-hidden>
      {src && broken !== src ? (
        // eslint-disable-next-line @next/next/no-img-element -- mostly on the token lists' servers, not ours
        <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setBroken(src)} className="h-full w-full object-cover" />
      ) : (
        // Undefined: still asking. Drawing the skyline first would only have it swapped out a moment later.
        profile !== undefined && <PriceSkyline hue={token.hue} prices={market?.prices ?? []} />
      )}
    </div>
  )
}

const STICKS = 15
const STEP = 24
const WIDTH = 14
const GROUND = 106
const FLOOR = 38
const W = 432
/** The bagholder: his height, and where he stands when nothing is going on. */
const TALL = 34
const HOME = 22 + STICKS * STEP + 12

/** What the skyline does, in turn, and for how long: it grows, he walks it, the tallest stick goes off and they all drop. */
const ACTS = [
  { name: 'rise', ms: 6_000 },
  { name: 'walk', ms: 7_200 },
  { name: 'blast', ms: 5_400 },
] as const
const HOP_MS = 380

/** The last price in each of `n` equal stretches of time, oldest first. */
function samples(prices: MarketView['prices'], n: number): number[] {
  if (prices.length < 2) return []
  const from = prices[0].at
  const step = (prices[prices.length - 1].at - from) / n || 1
  const out: number[] = []
  let i = 0
  for (let k = 1; k <= n; k++) {
    while (i + 1 < prices.length && prices[i + 1].at <= from + step * k) i++
    out.push(prices[i].price)
  }
  return out
}

/** The poster's jagged burst, around 0,0 with a radius of about 1. */
const BURST = Array.from({ length: 26 }, (_, i) => {
  const r = (i % 2 ? 0.52 : 1) * (0.88 + 0.12 * Math.cos(i * 2.7))
  const a = (i / 26) * 2 * Math.PI
  return `${(r * Math.cos(a)).toFixed(3)},${(r * Math.sin(a)).toFixed(3)}`
}).join(' ')

/** From the left edge, one hop per stick, down to where he stands. In steps from there, as an animation. */
function hops(sticks: readonly { x: number; h: number }[]): Keyframe[] {
  const at = [{ x: -10, y: 0 }, ...sticks.map(s => ({ x: s.x + WIDTH / 2, y: -s.h })), { x: HOME, y: 0 }]
  const n = at.length - 1
  const to = (x: number, y: number) => `translate(${(x - HOME).toFixed(1)}px, ${y.toFixed(1)}px)`
  return at.flatMap((p, i): Keyframe[] => {
    if (i === n) return [{ offset: 1, transform: to(p.x, p.y) }]
    const q = at[i + 1]
    return [
      { offset: i / n, transform: to(p.x, p.y), easing: 'linear' },
      { offset: (i + 0.2) / n, transform: to(p.x, p.y), easing: 'cubic-bezier(0.2, 0.6, 0.6, 1)' },
      { offset: (i + 0.6) / n, transform: to((p.x + q.x) / 2, Math.min(p.y, q.y) - 9), easing: 'cubic-bezier(0.4, 0, 0.8, 0.4)' },
    ]
  })
}

/**
 * For a coin without a banner: its own price as a row of sticks in the
 * poster's light, long violet shadows sweeping over the floor like a day going
 * by, and the bagholder living on them. The last stick moves with the price.
 */
function PriceSkyline({ hue, prices }: { hue: number; prices: MarketView['prices'] }) {
  const [act, setAct] = useState(0)
  const man = useRef<SVGGElement>(null)
  const row = samples(prices, STICKS)
  const lo = Math.min(...row)
  const span = Math.max(...row) - lo || 1
  const sticks = row.map((p, i) => ({ x: 22 + i * STEP, h: 10 + ((p - lo) / span) * 58 }))
  const ready = sticks.length > 0
  const now = ACTS[act].name
  const latest = useRef(sticks)
  useEffect(() => {
    latest.current = sticks
  })

  useEffect(() => {
    if (!ready || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const walk = ACTS[act].name === 'walk' ? man.current?.animate(hops(latest.current), { duration: HOP_MS * (STICKS + 1), fill: 'backwards' }) : undefined
    const next = setTimeout(() => setAct((act + 1) % ACTS.length), ACTS[act].ms)
    return () => {
      walk?.cancel()
      clearTimeout(next)
    }
  }, [act, ready])

  const top = sticks.reduce((best, s, i) => (s.h > sticks[best].h ? i : best), 0)
  // Growing runs from left to right; the blast runs outwards from the stick that goes off.
  const motion = (i: number) => ({
    className: `skyline-${now}`,
    style: { transformOrigin: `0px ${GROUND}px`, '--wait': `${now === 'rise' ? i * 50 : Math.abs(i - top) * 45}ms` } as React.CSSProperties,
  })
  return (
    <svg viewBox={`0 0 ${W} ${GROUND + FLOOR}`} preserveAspectRatio="xMidYMax slice" className="h-full w-full">
      <g className="skyline-shadows" style={{ transformOrigin: `0px ${GROUND}px` }}>
        {sticks.map((s, i) => (
          <rect key={i} x={s.x} y={GROUND} width={WIDTH} height={Math.min(FLOOR, s.h * 0.7)} fill="var(--color-accent)" {...motion(i)} />
        ))}
      </g>
      {sticks.map((s, i) => (
        <g key={i} {...motion(i)}>
          <rect x={s.x} width={WIDTH} style={{ y: GROUND - s.h, height: s.h, transition: 'y 700ms, height 700ms' }} fill={`hsl(${hue} 70% 62%)`} />
          <rect x={s.x + WIDTH - 5} width={5} style={{ y: GROUND - s.h, height: s.h, transition: 'y 700ms, height 700ms' }} fill={`hsl(${hue} 52% 40%)`} />
        </g>
      ))}
      {ready && now === 'blast' && (
        <g transform={`translate(${sticks[top].x + WIDTH / 2} ${GROUND - sticks[top].h})`}>
          <image href="/brand/intro-flame.webp" x={-13} y={-30} width={25} height={32} className="skyline-flame" />
          <polygon points={BURST} className="skyline-burst" fill="var(--color-ink)" />
        </g>
      )}
      {ready && (
        <g ref={man}>
          <svg x={HOME - TALL * 0.25} y={GROUND - TALL + 2} width={TALL / 2} height={TALL} viewBox="0 0 90 182" className="overflow-visible">
            <path d={BAGHOLDER} fillRule="evenodd" fill="var(--color-ink)" className={now === 'blast' ? 'skyline-startle' : undefined} />
          </svg>
        </g>
      )}
      <line x1={0} x2={W} y1={GROUND} y2={GROUND} stroke="var(--color-line-strong)" />
    </svg>
  )
}
