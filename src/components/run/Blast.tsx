import type { CSSProperties } from 'react'

/** The shot at the viewer: where the gun's mouth is on the screen, and how far the furthest corner. */
export interface Shot {
  x: number
  y: number
  far: number
  /** The game is ready: the sheet may come down. */
  open: boolean
}

/** Three drawings of a star, and then it is everything there is. */
export const GROW_MS = 126
/** Four drawings of the sheet in pieces. */
export const TEAR_MS = 180

/** Aims at whoever is looking, from this element: over the whole screen, or only over the window it is in. */
export function aim(mouth: Element, within: Element | null = null): Shot {
  const r = mouth.getBoundingClientRect()
  const { left, top, width, height } = within?.getBoundingClientRect() ?? { left: 0, top: 0, width: innerWidth, height: innerHeight }
  const [x, y] = [r.left + r.width / 2 - left, r.top + r.height / 2 - top]
  return { x, y, far: Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 20, open: false }
}

/** The same every time, but never even. */
const odd = (n: number) => {
  const v = Math.sin(n * 91.7 + 4.3) * 9301.7
  return v - Math.floor(v)
}

function star(r: number, spikes: number, deep: number, seed: number): string {
  return Array.from({ length: spikes * 2 }, (_, i) => {
    const a = ((i + (odd(i + seed) - 0.5) * 0.7) / (spikes * 2)) * Math.PI * 2
    const far = r * (i % 2 ? deep * (0.85 + odd(i + seed + 40) * 0.3) : 0.74 + odd(i + seed + 80) * 0.26)
    return `${(Math.cos(a) * far).toFixed(0)},${(Math.sin(a) * far).toFixed(0)}`
  }).join(' ')
}

/** How far each star goes, how many spikes it has, and how much of it is amber and cream. */
const STARS = [
  [0.17, 11, 0.42, 0.7, 0.4],
  [0.5, 14, 0.46, 0.78, 0.56],
  [1.25, 17, 0.52, 0.86, 0.74],
] as const

/** Where the sheet tears, in turns round the mouth. */
const TEARS = [0, 0.09, 0.2, 0.29, 0.42, 0.53, 0.61, 0.74, 0.86, 1]

/**
 * One flash of flat ink from the gun's mouth to the corners, held for as long as
 * the game needs, then torn away. Every drawing is a layer of its own that is
 * only shown or moved, so it goes on while the page is busy making the game.
 */
export function Blast({ shot }: { shot: Shot }) {
  const { x, y, far, open } = shot
  const at = (turn: number, r: number): [number, number] => [x + Math.cos(turn * Math.PI * 2) * r, y + Math.sin(turn * Math.PI * 2) * r]
  if (open)
    return TEARS.slice(1).map((to, i) => {
      const from = TEARS[i]
      const mid = (from + to) / 2
      const corners = [[x, y], at(from, far * 1.5), at(mid, far * 1.7), at(to, far * 1.5)]
      const [dx, dy] = at(mid, far)
      // No larger than the part of it that is on the screen.
      const [left, top] = [0, 1].map(k => Math.max(0, Math.min(...corners.map(c => c[k])) - 2))
      const right = Math.min(innerWidth, Math.max(...corners.map(c => c[0])) + 14)
      const low = Math.min(innerHeight, Math.max(...corners.map(c => c[1])) + 14)
      if (right <= left || low <= top) return null
      const points = corners.map(c => `${(c[0] - left).toFixed(0)},${(c[1] - top).toFixed(0)}`).join(' ')
      return (
        <svg key={i} aria-hidden className="blast shard" style={{ left, top, width: right - left, height: low - top, '--dx': `${(dx - x).toFixed(0)}px`, '--dy': `${(dy - y).toFixed(0)}px` } as CSSProperties}>
          <polygon points={points} transform="translate(9 11)" fill={i % 3 === 1 ? 'var(--color-amber)' : 'var(--color-red)'} />
          <polygon points={points} fill="var(--color-ink)" />
        </svg>
      )
    })
  return (
    <>
      {STARS.map(([r, spikes, deep, amber, cream], i) => (
        <svg key={i} aria-hidden className="blast star">
          <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
            <polygon points={star(far * r, spikes, deep, i * 7)} fill="var(--color-red)" />
            <polygon points={star(far * r * amber, spikes, deep, i * 7 + 2)} fill="var(--color-amber)" />
            <polygon points={star(far * r * cream, spikes, deep + 0.08, i * 7 + 5)} fill="var(--color-ink)" />
          </g>
        </svg>
      ))}
      <div className="blast sheet" />
      <Reloading />
    </>
  )
}

/** For somebody whose game takes its time. Not shown for the first half second. */
export function Reloading({ plain }: { plain?: boolean }) {
  return (
    <p role="status" className={plain ? 'blast-wait plain' : 'blast-wait'}>
      Reloading.
    </p>
  )
}
