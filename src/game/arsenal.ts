import { HELD, stampGun } from './guns'
import { INK, type Prints, burst } from './prints'
import type { Shot, WeaponKind } from './types'

/** What there is to throw, fire and swing, and what there is to throw it at. Cut out of the same paper as everything else. */

type G = CanvasRenderingContext2D

const poly = (g: G, ink: string, ...at: number[]) => {
  g.fillStyle = ink
  g.beginPath()
  for (let i = 0; i < at.length; i += 2) g.lineTo(at[i], at[i + 1])
  g.closePath()
  g.fill()
}

/** A green candle that has been bought at the market: wick first, on fire at the other end. */
function rocket(g: G, age: number, still: boolean) {
  const beat = still ? 0 : Math.floor(age * 24) % 2
  if (!still) {
    // What it leaves behind: flat puffs, smaller the older they are.
    const far = Math.min(1, age * 8)
    for (const [at, r, up] of [[34, 5, 1], [48, 6, -3], [64, 4.6, 2], [80, 3.2, -1], [94, 2, 2]] as const) {
      g.fillStyle = at > 60 ? INK.grey : INK.cream
      g.beginPath()
      g.arc(-at * far, up + (beat ? 1.4 : -1.4), r * far, 0, 7)
      g.fill()
    }
  }
  for (const [ink, long, half] of [[INK.paper, 27, 8.5], [INK.amber, 23, 6.4], [INK.cream, 13, 3.6]] as const) {
    const reach = long * (beat ? 1 : 0.76)
    poly(g, ink, -13, -half, -13 - reach * 0.5, -half * 0.7, -13 - reach * 0.44, -half * 0.2, -13 - reach, beat ? 1 : -1, -13 - reach * 0.5, half * 0.3, -13 - reach * 0.6, half * 0.8, -13, half)
  }
  poly(g, INK.paper, -17, -11, -5, -8, 15, -8, 17, -2, 27, -2, 27, 2, 17, 2, 15, 8, -5, 8, -17, 11)
  poly(g, INK.violet, -15, -9.4, -6, -5.4, -6, 5.4, -15, 9.4, -12, 0)
  g.fillStyle = INK.cream
  g.fillRect(13, -1.1, 12, 2.2)
  g.fillStyle = INK.mint
  g.fillRect(-10, -6, 24, 12)
  g.fillStyle = INK.violet
  g.fillRect(-10, 2.4, 24, 3.6)
  g.fillStyle = INK.cream
  g.fillRect(-10, -6, 3, 12)
}

/** Where a stick's fuse ends, on its way through the air: the sparks come from there. */
export const lit = (s: Shot, still: boolean): [x: number, y: number] => {
  const a = turnOf(s, still)
  return [s.x + Math.cos(a) * 15 + Math.sin(a) * 5, -s.y + Math.sin(a) * 15 - Math.cos(a) * 5]
}
const turnOf = (s: Shot, still: boolean) => (still ? -0.6 : s.age * 17 - 0.6)

/** Something on its way. `px` is device pixels to a unit, `bore` how far the end of the barrel is from where the rules let go of it. */
export function drawShot(g: G, prints: Prints, s: Shot, still: boolean, px: number, bore: readonly [x: number, y: number]) {
  g.save()
  // It leaves the barrel, and is where the rules say a moment later.
  const near = (age: number) => Math.max(0, 1 - age / 0.13)
  const at = (age: number) => [s.x - s.vx * (s.age - age) + bore[0] * near(age), -s.y + s.vy * (s.age - age) + bore[1] * near(age)] as const
  if (s.kind === 'candle') {
    g.translate(...at(s.age))
    g.rotate(Math.atan2(-s.vy, s.vx))
    g.scale(0.86, 0.86)
    rocket(g, s.age, still)
  } else if (s.kind === 'bullet') {
    // One clean cut across the paper: a point, and where it has been.
    const [hx, hy] = at(s.age)
    const [tx, ty] = at(Math.max(0, s.age - (still ? 0.008 : 0.075)))
    const long = Math.hypot(hx - tx, hy - ty)
    g.translate(hx, hy)
    g.rotate(long > 1 ? Math.atan2(hy - ty, hx - tx) : 0)
    poly(g, INK.paper, 15, 0, 5, -4.6, -long - 14, 0, 5, 4.6)
    poly(g, INK.cream, 12, 0, 4, -2.7, -long, 0, 4, 2.7)
  } else {
    g.translate(s.x, -s.y)
    const turn = turnOf(s, still)
    if (!still)
      // Two arcs, the way its ends have just come.
      for (const half of [0, Math.PI]) {
        g.fillStyle = half ? INK.red : INK.cream
        g.beginPath()
        g.arc(0, 0, 16, turn + half - 1.25, turn + half - 0.35)
        g.arc(0, 0, 12, turn + half - 0.35, turn + half - 1.25, true)
        g.fill()
      }
    const k = HELD.stick.k * 1.15
    const beat = still ? 0 : Math.floor(s.age * 24)
    g.rotate(turn)
    stampGun(g, prints, 'stick', k, k * px, 1, 0, 2)
    burst(g, 16.5, -4, 6.2, 7, beat, INK.paper, 0.5)
    burst(g, 16.5, -4, 4.6, 7, beat, INK.amber, 0.45)
    burst(g, 16.5, -4, 2.3, 6, beat + 1, INK.cream, 0.5)
  }
  g.restore()
}

/** A weapon by itself, about (0, 0) and `wide` units across. `px` is device pixels to a unit. */
export function weaponBadge(g: G, prints: Prints, kind: WeaponKind | 'wallet' | 'stick', wide = 34, px = 1, left = 9) {
  if (kind !== 'wallet') {
    const { wide: across, tilt } = HELD[kind]
    return stampGun(g, prints, kind, wide / across, (wide / across) * px, left, tilt)
  }
  g.save()
  // A cold wallet: a small safe with a screen.
  g.fillStyle = INK.violet
  g.beginPath()
  g.roundRect(-17, -10, 34, 20, 5)
  g.fill()
  prints.stamp(g, 'violet', 14, -8, 16, 18)
  g.fillStyle = INK.cream
  g.fillRect(-13, -6, 16, 12)
  g.fillStyle = INK.paper
  g.fillRect(-10.5, -2.8, 11, 1.8)
  g.fillRect(-10.5, 1.2, 7, 1.8)
  g.fillStyle = INK.cream
  g.beginPath()
  g.arc(9.4, 0, 3.4, 0, 7)
  g.fill()
  g.restore()
}

/** The sweep of the hammer: a flat sickle, thin where it began and fat behind the head, which is at `to`. `k` runs from 0 to 1. */
export function swoosh(g: G, x: number, y: number, r: number, start: number, to: number, k: number) {
  // Its tail catches up with the head.
  const from = start + (to - start) * k ** 1.6
  if (to - from < 0.08) return
  const n = 12
  for (const [ink, out, fat] of [[INK.paper, r + 4, 0.42], [INK.cream, r, 0.34], [INK.mint, r * 0.93, 0.18], [INK.paper, r * 0.85, 0.035]] as const) {
    g.fillStyle = ink
    g.beginPath()
    g.arc(x, y, out, from, to)
    for (let i = n; i >= 0; i--) {
      const a = from + ((to - from) * i) / n
      const inner = out * (1 - fat * (i / n) ** 1.3)
      g.lineTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner)
    }
    g.closePath()
    g.fill()
  }
}

/**
 * Out of the blindfold and off the edge of the screen, in six drawings: `k` runs from 0 to 1.
 * Whole at first, with teeth along it; then it comes apart into lengths; then only the dots are left.
 */
export function beam(g: G, x: number, y: number, to: number, k: number, beat: number) {
  const sheet = Math.min(5, Math.floor(k * 6))
  const fat = [15, 12.5, 11, 9, 6, 4][sheet]
  const jag = (n: number) => (((beat * 7 + n * 13) % 5) + 5) % 5 / 5
  g.beginPath()
  if (sheet === 5) {
    // Three rows of halftone where it was.
    g.fillStyle = INK.red
    for (let i = 0, at = x + 30; at < to; i++, at += 9) {
      const r = 2.7 * (1 - jag(Math.floor(i / 4)) * 0.7)
      const up = ((i % 3) - 1) * 6
      g.moveTo(at + r, y + up)
      g.arc(at, y + up, r, 0, 7)
    }
    g.fill()
    return
  }
  if (sheet === 4) {
    for (const [ink, half, cut] of [[INK.paper, fat + 2.6, -4], [INK.red, fat, 0], [INK.cream, 1.7, 9]] as const) {
      g.fillStyle = ink
      g.beginPath()
      for (let i = 0, at = x + 26; at < to; i++, at += 96) {
        const [from, end] = [at + jag(i) * 30 + cut, at + 62 + jag(i + 2) * 30 - cut]
        g.moveTo(from, y)
        g.lineTo(from + 12, y - half)
        g.lineTo(end + 8, y - half)
        g.lineTo(end - 4, y + half)
        g.lineTo(from + 6, y + half)
        g.closePath()
      }
      g.fill()
    }
    return
  }
  // Long flat teeth along both edges, all leaning the way it goes.
  const each = 74
  const n = Math.ceil((to - x) / each)
  for (const [ink, half, tooth] of [[INK.paper, fat + 3.5, 8], [INK.red, fat, 8], [INK.cream, fat * (sheet ? 0.4 : 0.62), 1.6]] as const) {
    g.fillStyle = ink
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + 16, y - half)
    for (let i = 0; i < n; i++) {
      const at = x + 16 + i * each + jag(i) * 26 + each * 0.7
      g.lineTo(at, y - half - tooth * jag(i + 2))
      g.lineTo(at, y - half)
    }
    g.lineTo(to, y - half)
    g.lineTo(to, y + half)
    for (let i = n - 1; i >= 0; i--) {
      const at = x + 16 + i * each + jag(i + 3) * 26 + each * 0.7
      g.lineTo(at, y + half)
      g.lineTo(at, y + half + tooth * jag(i + 1))
    }
    g.lineTo(x + 16, y + half)
    g.closePath()
    g.fill()
  }
  if (sheet > 0) {
    // Slivers thrown off it, thin end first.
    g.fillStyle = INK.cream
    g.beginPath()
    for (let i = 0, at = x + 50; at < to; i++, at += 86) {
      const from = at + jag(i * 3) * 50
      const up = (i % 2 ? 1 : -1) * (fat + 9 + sheet * 3)
      g.moveTo(from, y + up)
      g.lineTo(from + 34, y + up * 1.12)
      g.lineTo(from + 30, y + up * 0.9)
    }
    g.fill()
  }
  burst(g, x + 5, y, fat * 2.3, 8, beat % 4, INK.paper, 0.5)
  burst(g, x + 5, y, fat * 2, 8, beat % 4, INK.cream, 0.45)
  burst(g, x + 5, y, fat * 0.9, 7, (beat % 4) + 1, INK.red, 0.5)
}

export { barrier, bear, orders, parachute, plane } from './foes'
