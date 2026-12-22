import type { FeedItem, PersonaKey, RoundResult } from '@/demo/market'
import type { Ranked } from '@/engine/ranking'
import type { Rules } from '@/engine/rules'

export type { FeedItem, RoundResult, PaidWinner } from '@/demo/market'

/**
 * Everything a page needs to draw one token's market. The demo's simulated
 * market implements it in the browser; live mode will build the same shape
 * from the stored ledger, so pages never know which one they are showing.
 */
export interface MarketView {
  readonly rules: Rules
  /** The market's clock, in ms. Times in prices, results and feed use it. */
  readonly now: number
  readonly round: number
  readonly msLeft: number
  /** Countdown for display, smoothed between ticks. */
  readonly displayMsLeft: number
  readonly pot: number
  /** SOL per token. */
  readonly price: number
  /**
   * The price the line is ranked at, when it differs from `price`: what the
   * round would close at if it ended now (a time-weighted average over the
   * last `rules.closeWindowMinutes`).
   */
  readonly closePrice?: number
  readonly startPrice: number
  readonly prices: readonly { at: number; price: number }[]
  /** Newest first. */
  readonly results: readonly RoundResult[]
  /** Newest first. */
  readonly feed: readonly FeedItem[]
  readonly volumeSol: number
  readonly paidOutSol: number
  readonly burnedTokens: number
  ranked(): Ranked[]
  /** A wallet's latest market buys, oldest first (at most the last 8). Live mode reads them from the trade ledger. */
  buysOf(wallet: string): readonly { at: number; sol: number }[]
  /** The demo's named cast (Top Ticker, Paper Hands...). Live wallets have no persona. */
  wallet(address: string): { persona: PersonaKey } | undefined
  /** The visitor's demo wallet, if they have one in this market. */
  readonly youAddress: string | null
  /** Wallets holding the token, when the view knows more holders than ranked() returns. */
  readonly holderCount?: number
  /** Board counts over every holder, when ranked() returns only the top of the board. */
  readonly counts?: { qualify: number; holding: number; profit: number }
}
