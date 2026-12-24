'use client'

import { useEffect, useRef } from 'react'
import { BAGHOLDER } from '@/components/site/Bagholder'
import './top-buyer.css'

/** Heights of a made-up chart: it climbs to the one stick somebody had to believe in, then falls. */
const STICKS = [50, 78, 66, 106, 92, 136, 182, 142, 110, 72]
const TOP = STICKS.indexOf(Math.max(...STICKS))
const W = 560
const H = 352
const GROUND = 290
const STEP = 50
const WIDTH = 42
/** The poster's stick, which has its fuse above the lid. */
const ART = { w: 232, h: 1088, lid: 66 }
const SCALE = WIDTH / ART.w
const MAN = 74

const x = (i: number) => 4 + i * STEP
const paid = GROUND - STICKS[TOP]
const now = GROUND - STICKS[STICKS.length - 1]
const gap = x(STICKS.length - 1) + WIDTH + 14

/** Whoever bought the top, on it, and how far the price has fallen since: that gap is their place in line. */
function Chart() {
  const box = useRef<SVGSVGElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el || el.getBoundingClientRect().top < window.innerHeight * 0.8) return
    el.dataset.show = 'wait'
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      el.dataset.show = 'play'
      seen.disconnect()
    }, { threshold: 0.45 })
    seen.observe(el)
    return () => seen.disconnect()
  }, [])
  return (
    <svg ref={box} viewBox={`0 0 ${W} ${H}`} className="top-buyer block h-auto w-full" role="img" aria-label="A drawn chart that climbs to a top and falls again. The buyer of the top stands on the tallest stick. The further the price is below what they paid, the nearer they are to the front of the line.">
      <clipPath id="top-floor">
        <rect width={W} height={GROUND} />
      </clipPath>
      {STICKS.map((h, i) => {
        const long = h * 0.32
        return (
          <g key={i} className="top-stick" style={{ transformOrigin: `0px ${GROUND}px`, '--wait': `${i * 70}ms` } as React.CSSProperties}>
            <path d={`M${x(i) + 1} ${GROUND}h${WIDTH - 2}l${long * 1.5} ${long}h${2 - WIDTH}z`} fill="var(--color-accent)" />
            <image href="/brand/intro-stick.webp" x={x(i)} y={GROUND - h - ART.lid * SCALE} width={WIDTH} height={ART.h * SCALE} clipPath="url(#top-floor)" />
          </g>
        )
      })}

      <g className="top-man">
        <svg x={x(TOP) + WIDTH / 2 - MAN / 4} y={paid - MAN + 8} width={MAN / 2} height={MAN} viewBox="0 0 90 182" className="overflow-visible">
          <path d={BAGHOLDER} fillRule="evenodd" fill="var(--color-ink)" />
        </svg>
        <text x={x(TOP) - 6} y={paid - 26} textAnchor="end" className="fill-ink text-[21px] font-semibold">
          bought the top
        </text>
      </g>

      <g className="top-gap">
        <g stroke="var(--color-mint)" strokeWidth={2.5} fill="none">
          <line x1={x(TOP) + WIDTH + 8} x2={gap + 9} y1={paid} y2={paid} strokeDasharray="6 6" />
          <path d={`M${gap} ${paid + 8}V${now}M${gap - 8} ${now - 10}l8 10l8-10`} strokeLinejoin="round" />
        </g>
        <text x={gap + 9} y={paid - 40} textAnchor="end" className="fill-mint text-[21px] font-semibold">
          furthest down,
        </text>
        <text x={gap + 9} y={paid - 15} textAnchor="end" className="fill-mint text-[21px] font-semibold">
          first in line
        </text>
      </g>
    </svg>
  )
}

/** Why a coin should want this: the buyer of the top is its biggest believer, and usually the one it forgets. */
export function TopBuyer() {
  return (
    <section aria-labelledby="top-heading" className="mt-16 grid items-center gap-x-16 gap-y-8 lg:grid-cols-2">
      <div>
        <h2 id="top-heading" className="display text-4xl font-semibold sm:text-5xl">
          Somebody has to buy your top.
        </h2>
        <p className="mt-4 max-w-xl text-ink-2">
          That’s how a coin finds its price: somebody thinks it goes higher than it has ever been, and pays for it. Nobody believes in your coin more than they do.
        </p>
        <p className="mt-3 max-w-xl text-ink-2">
          Most coins leave them alone with the first red candle. Here your creator fees build a pot for them. When it pays, the holders furthest below their average buy come first, as long as they never sold.
        </p>
      </div>
      <Chart />
    </section>
  )
}
