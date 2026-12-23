import type { PriceLife } from '@/lib/price-life'
import { PRICE_BUCKET_MS, PRICE_MIN_SOL } from './prices'
import type { Candle, LiveStore } from './store'

/**
 * Every price a coin ever had, for its chart, in about the same number of
 * points whether it is a day or a year old. The live feed carries the last six
 * hours in detail; this is for what came before.
 */

const MIN = 60_000
const DAY = 24 * 60 * MIN
/** How far back each step reaches. What is older than all of them gets a step that fits. */
const TIERS = [
  { back: DAY, step: 5 * MIN },
  { back: 7 * DAY, step: 30 * MIN },
]
const OLD_STEPS = [60, 120, 240, 720, 1440, 10_080].map(m => m * MIN)
const OLD_POINTS = 240
/** A high or low this close to its neighbours isn't worth a point of its own. */
const STANDS_OUT = 0.002

const short = (n: number) => Number(n.toPrecision(5))

/** From oldest to newest, meeting exactly: which stretch is read at which step. */
export function stretches(since: number, now: number): { from: number; to: number; step: number }[] {
  const out: { from: number; to: number; step: number }[] = []
  let to = now
  for (const { back, step } of TIERS) {
    if (to < since) return out
    // On a whole step, so the same trades fall in the same points at every look.
    const from = Math.max(since, Math.floor((now - back) / step) * step)
    out.unshift({ from, to, step })
    to = from - 1
  }
  if (to >= since) out.unshift({ from: since, to, step: OLD_STEPS.find(s => (to - since) / s <= OLD_POINTS) ?? OLD_STEPS[OLD_STEPS.length - 1] })
  return out
}

/** Where each candle ended, and its high and low when they stick out, in the order they happened. */
export function outline(candles: readonly Candle[]): { at: number; price: number }[] {
  const out: { at: number; price: number }[] = []
  for (const c of candles) {
    const before = out[out.length - 1]?.price ?? c.price
    const top = Math.max(before, c.price) * (1 + STANDS_OUT)
    const bottom = Math.min(before, c.price) * (1 - STANDS_OUT)
    const ends = [...(c.high.price > top ? [c.high] : []), ...(c.low.price < bottom ? [c.low] : [])].sort((a, b) => a.at - b.at)
    for (const p of [...ends, { at: c.at, price: c.price }]) if (out[out.length - 1]?.at !== p.at) out.push({ at: p.at, price: p.price })
  }
  return out
}

const kept = new WeakMap<LiveStore, { at: number; value: Promise<PriceLife | null> }>()
/** The past hardly changes, and the feed has what is new. */
const REUSE_MS = 5 * MIN

/** Null for a coin nobody has traded yet. Shared within an instance for a few minutes. */
export function priceLife(store: LiveStore, now = Date.now()): Promise<PriceLife | null> {
  const last = kept.get(store)
  if (last && now >= last.at && now - last.at < REUSE_MS) return last.value
  const value = read(store, now)
  kept.set(store, { at: now, value })
  value.catch(() => kept.delete(store))
  return value
}

async function read(store: LiveStore, now: number): Promise<PriceLife | null> {
  const since = await store.firstTradeAt()
  if (since == null || since > now) return null
  const parts = await Promise.all(stretches(since, now).map(s => store.candles(s.from, s.to, PRICE_BUCKET_MS, s.step, PRICE_MIN_SOL)))
  return { now, since, points: outline(parts.flat()).map(p => [Math.round((p.at - since) / 1000), short(p.price)]) }
}
