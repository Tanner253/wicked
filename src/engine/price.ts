import { DEFAULT_RULES, type Rules } from './rules'

/** A price at a moment: SOL per token, unix ms. */
export interface PricePoint {
  at: number
  price: number
}

/**
 * Time-weighted average price over [from, to]. Each point's price holds until
 * the next point, and the price going in is the last point at or before
 * `from`. Points must be oldest first. Without a point at or before `from`,
 * the average covers only the part of the window after the first point. Null
 * when no point prices any of the window.
 *
 * This is what makes a spike useless: a price that lasted seconds weighs
 * seconds, however high it went.
 */
export function twap(points: readonly PricePoint[], from: number, to: number): number | null {
  if (!(to > from)) return null
  // The first point after `from`; the one before it, if any, is the price going in.
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (points[mid].at <= from) lo = mid + 1
    else hi = mid
  }
  let price = lo > 0 ? points[lo - 1].price : null
  let t = from
  let area = 0
  let covered = 0
  for (let i = lo; i < points.length && points[i].at < to; i++) {
    if (price != null) {
      area += price * (points[i].at - t)
      covered += points[i].at - t
    }
    t = points[i].at
    price = points[i].price
  }
  if (price != null) {
    area += price * (to - t)
    covered += to - t
  }
  return covered > 0 ? area / covered : null
}

/** The window a round's closing price averages over: the last `closeWindowMinutes` before 0:00. */
export function closeWindow(endsAt: number, rules: Rules = DEFAULT_RULES): [from: number, to: number] {
  return [endsAt - rules.closeWindowMinutes * 60_000, endsAt]
}
