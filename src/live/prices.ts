import { closeWindow, twap, type PricePoint } from '@/engine/price'
import type { Rules } from '@/engine/rules'
import type { LiveStore } from './store'

/**
 * Prices live mode's rules use: lot caps and the closing price. They come from
 * 15-second buckets of every buy and sell, each priced at its total SOL over
 * its total tokens. A bucket counts only when its trades add up to at least
 * PRICE_MIN_SOL, so one dust trade can't set a price, while a dump split into
 * hundreds of dust sells still adds up and moves it.
 */
export const PRICE_MIN_SOL = 0.01
export const PRICE_BUCKET_MS = 15_000

/** Looked back over in the same query, for the price going into a window. */
const NEAR_MS = 15 * 60_000
/** Looked back over in a second query when the near range has no bucket. */
const FAR_MS = 6 * 60 * 60_000

const bucketStart = (at: number) => Math.floor(at / PRICE_BUCKET_MS) * PRICE_BUCKET_MS

/**
 * Bucket prices for a TWAP over [from, to], oldest first, starting with the
 * price going in: the last bucket at or before `from`. Usually one query.
 * Past six hours back, the price going in is the last single trade of at
 * least PRICE_MIN_SOL.
 */
export async function tradePoints(store: LiveStore, from: number, to: number): Promise<PricePoint[]> {
  const near = bucketStart(from - NEAR_MS)
  const points = await store.tradeBuckets(near, to, PRICE_BUCKET_MS, PRICE_MIN_SOL)
  if (points.length > 0 && points[0].at <= from) return points
  const far = await store.tradeBuckets(near - FAR_MS, near - 1, PRICE_BUCKET_MS, PRICE_MIN_SOL)
  if (far.length > 0) return [far[far.length - 1], ...points]
  const last = await store.lastTradeAt(near - 1, PRICE_MIN_SOL)
  return last && last.tokens > 0 ? [{ at: last.at, price: last.sol / last.tokens }, ...points] : points
}

/**
 * The closing price at `at`: the time-weighted average of the bucket prices
 * over the last `closeWindowMinutes`, so a dump (or pump) in the final seconds
 * can't set it. With no bucket of PRICE_MIN_SOL ever, the last trade of any
 * size, then `lastPrice`.
 */
export async function closingPrice(store: LiveStore, rules: Rules, at: number, lastPrice: number | null): Promise<number> {
  return (await closeOf(store, rules, at, lastPrice)).price
}

/** The closing price with the points it averages, for a round's receipt. No points when it fell back to a single trade. */
export async function closeOf(store: LiveStore, rules: Rules, at: number, lastPrice: number | null): Promise<{ price: number; points: PricePoint[] }> {
  const [from, to] = closeWindow(at, rules)
  const points = await tradePoints(store, from, to)
  const avg = twap(points, from, to)
  if (avg != null) {
    // The price going in, then everything inside the window: all the average reads.
    const start = Math.max(0, points.findLastIndex(p => p.at <= from))
    return { price: avg, points: points.slice(start).filter(p => p.at < to) }
  }
  const last = await store.lastTradeAt(at)
  return { price: last && last.tokens > 0 ? last.sol / last.tokens : (lastPrice ?? 0), points: [] }
}
