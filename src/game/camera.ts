import { lateMax, quickness } from './tune'

/** This far past the left edge and there is nothing left to see of a runner with their hands on a wall. */
export const EDGE = 20
/** The most road a narrow screen shows, in units. Any more, and nobody can tell what is on it. */
const NARROW_MAX = 1060
/** However fast it goes, a screen that can shows at least so many seconds of road ahead. */
const SEEN_S = 0.8

/**
 * What a screen of w by h pixels shows at a speed: how many pixels a unit is, and how many units in from the left
 * edge the runner is. Far enough back to see what is coming, and further still when it comes quickly. A narrow
 * screen has to go back a good deal more than a wide one.
 */
export function framing(w: number, h: number, v: number): { s: number; rest: number } {
  const fast = Math.max(0, quickness(v))
  const s = Math.min(h / (h < 500 ? 640 + 60 * fast : 770 + 110 * fast), w / Math.min(NARROW_MAX, 610 + 320 * fast))
  const wide = w / s
  // Never further in than the rules let anyone fall behind, so being held up scrolls at full speed. On a narrow screen
  // only as far in as leaves the road ahead in sight: every unit of it is a unit of scroll.
  const third = wide * (0.25 + 0.015 * Math.min(1, Math.max(0, (wide - 560) / 420)))
  return { s, rest: Math.min(lateMax(v) - EDGE, Math.max(200, Math.min(third, wide - SEEN_S * v))) }
}
