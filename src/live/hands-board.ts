import { MOST_HANDS, handsFrom, handsOf, worstDrop, type Drop, type Hand, type HandsBoard } from '@/lib/hands'
import { TOKEN_SUPPLY } from '@/demo/tokens'
import type { PricePoint } from '@/lib/chart'
import { isWallet } from './parse'
import type { Standing } from './snapshot'
import type { LiveStore } from './store'

/** Points on the board's chart. */
const POINTS = 240
/** The past hardly changes: it is read again this often, not for every request. */
const REUSE_MS = 5 * 60_000

const pasts = new WeakMap<LiveStore, { at: number; from: number; points: PricePoint[] }>()

/**
 * How much time one point stands for: whole minutes from a short list, so the
 * same trades end up in the same points a while later, and the drop a wallet
 * sat through doesn't change by a percent from one look to the next.
 */
const STEPS = [1, 2, 5, 10, 15, 30, 60].map(m => m * 60_000)
const stepOf = (ms: number) => STEPS.find(s => ms / s <= POINTS) ?? STEPS[STEPS.length - 1]

const short = (n: number) => Number(n.toPrecision(5))

async function pricesSince(store: LiveStore, from: number, now: number): Promise<PricePoint[]> {
  const kept = pasts.get(store)
  // The left edge drifts a little as time goes on. Only a new longest holder moves it for real.
  if (kept && now >= kept.at && now - kept.at < REUSE_MS && Math.abs(kept.from - from) < REUSE_MS) return kept.points
  const [before, points] = await Promise.all([store.lastTradeAt(from), store.pricePoints(from, now, stepOf(now - from))])
  const all = points.map(p => ({ at: p.at, price: short(p.price) }))
  if (before && before.tokens > 0) all.unshift({ at: from, price: short(before.sol / before.tokens) })
  pasts.set(store, { at: now, from, points: all })
  return all
}

/** With the price of the moment at the end. */
const withNow = (prices: PricePoint[], now: number, price: number): PricePoint[] => (price > 0 ? [...prices.filter(p => p.at < now), { at: now, price: short(price) }] : prices)

const allHands = (s: Standing) => handsOf(s.stored.values(), s.snapshot.rules.minBalance, w => s.excluded.has(w) || !isWallet(w))

/** One wallet that never sold, for its card. */
export interface HandCard {
  now: number
  supply: number
  hand: Hand
  /** Its place by how long it has held, of `count`. */
  place: number
  count: number
  /** When it bought, oldest first. */
  buys: number[]
  /** The worst it sat through, measured as the board measures it. */
  drop: Drop | null
  /** Prices from shortly before its first buy. */
  from: number
  prices: PricePoint[]
}

/** Null for a wallet that isn't on the board. */
export async function handOf(store: LiveStore, s: Standing, wallet: string): Promise<HandCard | null> {
  const all = allHands(s)
  const i = all.findIndex(h => h.wallet === wallet)
  if (i < 0) return null
  const { serverNow: now, supply, price } = s.snapshot
  const hand = all[i]
  const from = handsFrom([hand], now)
  const [board, before, points] = await Promise.all([pricesSince(store, handsFrom(all, now), now), store.lastTradeAt(from), store.pricePoints(from, now, Math.max(1_000, Math.ceil((now - from) / POINTS)))])
  const prices = points.map(p => ({ at: p.at, price: p.price }))
  if (before && before.tokens > 0) prices.unshift({ at: from, price: before.sol / before.tokens })
  if (price > 0) prices.push({ at: now, price })
  const buys = [hand.since, ...(s.stored.get(wallet)?.buys ?? []).map(b => b.at).filter(at => at > hand.since)]
  return { now, supply: supply ?? TOKEN_SUPPLY, hand, place: i + 1, count: all.length, buys, drop: worstDrop(withNow(board, now, price), hand.since), from, prices }
}

/** Every wallet that never sold, from a standing already worked out. */
export async function boardOf(store: LiveStore, s: Standing, most = MOST_HANDS): Promise<HandsBoard> {
  const { serverNow: now, rules, supply, holderCount, price } = s.snapshot
  const all = allHands(s)
  const hands = all.slice(0, most)
  const prices = await pricesSince(store, handsFrom(hands, now), now)
  return {
    now,
    supply: supply ?? TOKEN_SUPPLY,
    minBalance: rules.minBalance,
    holders: holderCount,
    count: all.length,
    tokens: all.reduce((t, h) => t + h.balance, 0),
    hands,
    prices: withNow(prices, now, price),
  }
}
