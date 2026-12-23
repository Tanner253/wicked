import type { Holder } from '@/engine/types'
import { priceAt, type PricePoint } from './chart'

/** The diamond hands board: wallets that never sold or sent away a token since their first buy. */

export interface Hand {
  wallet: string
  /** Its first buy, unix ms. */
  since: number
  /** Tokens it holds. */
  balance: number
}

export interface HandsBoard {
  /** The clock `since` and `prices` are on, when this was built. */
  now: number
  /** Tokens that exist. */
  supply: number
  /** The smallest bag that counts. */
  minBalance: number
  /** Wallets that hold any. */
  holders: number
  /** How many never sold, and what they hold together. More than `hands` lists if there are very many. */
  count: number
  tokens: number
  /** Held longest first. */
  hands: Hand[]
  /** Prices since the first of them bought. */
  prices: PricePoint[]
}

/** The most a board lists. */
export const MOST_HANDS = 300
/** How far back its chart goes at most. */
export const HANDS_CHART_MS = 7 * 24 * 60 * 60_000

/** Held longest first; of two that bought at once, the bigger bag. `skip` are wallets that aren't holders like the others: the creator's, the team's, programs. */
export function handsOf(holders: Iterable<Holder>, minBalance: number, skip: (wallet: string) => boolean = () => false): Hand[] {
  const hands: Hand[] = []
  for (const h of holders) {
    if (h.sold || h.movedOut || h.firstBuyAt == null || !(h.bought > 0) || !(h.balance > 0) || h.balance < minBalance || skip(h.wallet)) continue
    hands.push({ wallet: h.wallet, since: h.firstBuyAt, balance: Math.round(h.balance) })
  }
  return hands.sort((a, b) => a.since - b.since || b.balance - a.balance)
}

export interface Drop {
  /** How far the price fell, in %, as a positive number. */
  pct: number
  high: PricePoint
  low: PricePoint
}

/** The deepest fall in the price from any high since `since` to a later low. Null while it has only gone up. */
export function worstDrop(prices: readonly PricePoint[], since: number): Drop | null {
  if (prices.length === 0) return null
  let high: PricePoint = { at: Math.max(since, prices[0].at), price: priceAt(prices, since) }
  let worst: Drop | null = null
  for (const p of prices) {
    if (p.at <= high.at || p.at < since) continue
    if (p.price >= high.price) high = p
    else {
      const pct = (1 - p.price / high.price) * 100
      if (!worst || pct > worst.pct) worst = { pct, high, low: p }
    }
  }
  return worst
}

/** The left edge of the board's chart: just before its first buy, or as far back as the chart goes. */
export function handsFrom(hands: readonly Hand[], now: number): number {
  const first = hands[0]?.since ?? now - 60 * 60_000
  // A little room, so the first buy isn't cut in half by the edge.
  return Math.max(now - HANDS_CHART_MS, Math.min(first - (now - first) * 0.02, now - 10 * 60_000))
}
