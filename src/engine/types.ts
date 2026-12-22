/**
 * Core types shared by the live engine and the demo.
 *
 * Amounts are in display units (tokens, SOL), not base units. Ranking only
 * needs ratios, and doubles carry ~15 significant digits, which is plenty for
 * a VWAP. Anything that moves real money converts back to base units at the
 * edge and clamps to the on-chain balance.
 */

export type Side = 'buy' | 'sell'

/** Where a trade happened: the pump.fun bonding curve or the PumpSwap AMM after graduation. */
export type Venue = 'curve' | 'amm'

export interface Trade {
  /** Transaction signature (or a synthetic id in the demo). */
  id: string
  wallet: string
  side: Side
  tokens: number
  sol: number
  /** Unix milliseconds. */
  at: number
  venue: Venue
}

/**
 * A lot: a wallet's market buys within one clock minute, timed at the last of
 * them. Kept on the holder until its cap is known and it is an hour older than
 * the wallet's newest lot.
 */
export interface RecentBuy {
  /** Unix ms of the lot's last buy. */
  at: number
  tokens: number
  sol: number
  /**
   * The token's time-weighted average price over [at, at + minHoldMinutes],
   * set once that window has closed. The lot counts at the lower of what it
   * paid and this, so a spike that was dumped straight away counts at the
   * price that lasted.
   */
  cap?: number
}

/** Everything the rules need to know about one wallet. */
export interface Holder {
  wallet: string
  /** Current token balance. */
  balance: number
  /** Tokens bought on the market. Gifts and payouts are not counted. */
  bought: number
  /** SOL spent on those buys. */
  spent: number
  /** First market buy, unix ms. */
  firstBuyAt: number | null
  /** Ever sold any amount. */
  sold: boolean
  /** Ever sent tokens to another wallet. */
  movedOut: boolean
  /** Ever received tokens from another wallet (not counting payouts). */
  gotTransfer: boolean
  /** Round number of the last win, if any. */
  lastWinRound: number | null
  /**
   * Lots, oldest first: every lot not yet capped, and capped ones up to an
   * hour older than the newest (see ledger.ts). A lot counts toward the
   * average buy and the loss only once it is `minHoldMinutes` old, and at no
   * more than its cap. Holders stored before this field existed don't have
   * it: all their buys count as matured, at the price paid.
   */
  recent?: RecentBuy[]
  /** SOL of lots dropped from `recent` that their caps kept from counting. */
  capCutSol?: number
  /**
   * SOL paid to this wallet by every round it won, over its life. The rules
   * count only the loss not yet paid, so a wallet is never paid more than it
   * is down, however many rounds it wins. Missing means 0.
   */
  paidSol?: number
  /** SOL received from every sale. For showing profit and loss; the rules never read it. Missing means 0. */
  soldSol?: number
}

/** Live numbers a verdict depends on. */
export interface RoundContext {
  /** Token price in SOL. */
  price: number
  /** SOL in the pot right now. */
  pot: number
  /** Unix ms. */
  now: number
  /** The round currently counting down. */
  round: number
  /**
   * The token's time-weighted average price over [from, to], when the caller
   * has the price history. Used to cap a matured lot that has no cap yet;
   * without it such a lot counts at the price it paid.
   */
  twap?: (from: number, to: number) => number | null
}
