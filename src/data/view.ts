import { TOKEN_SUPPLY } from '@/demo/tokens'
import type { FeedItem, PersonaKey, RoundResult } from '@/demo/market'
import type { Ranked } from '@/engine/ranking'
import type { Rules, Verdict } from '@/engine/rules'
import type { Blocked } from '@/lib/why'
import type { Holder, Side } from '@/engine/types'

export type { FeedItem, RoundResult, PaidWinner } from '@/demo/market'

/** One buy or sell, as the chart and the trade feed show it. */
export interface TradeMark {
  id: string
  at: number
  /** Null for a demo sale by a holder too early to be on the board, or a demo buyback. */
  wallet: string | null
  side: Side
  sol: number
  /** The demo's buyback, paid for by the burn share. Live ones come from the payout wallet. */
  buyback?: true
}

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
  /** SOL from the latest trades that is on its way to the pot, but too little to be claimed yet. */
  readonly coming?: number
  /** SOL the pot must hold to be paid out. Missing means any amount. */
  readonly minPot?: number
  /** `off` while payouts are switched off, `high` while they are paused until a new all-time high. */
  readonly holdsBack?: 'off' | 'high' | null
  /** The price that high has to beat, SOL per token, while payouts are paused for it. */
  readonly until?: number
  /** When a new high switched payouts back on, until the first one since. */
  readonly openedAt?: number
  /** SOL per token. */
  readonly price: number
  readonly startPrice: number
  /** Tokens that exist, when it isn't the billion every pump.fun coin starts with (some have been burned). */
  readonly supply?: number
  readonly prices: readonly { at: number; price: number }[]
  /** Newest first. */
  readonly results: readonly RoundResult[]
  /** The last round that paid somebody, when it is longer ago than `results` goes. Null if there never was one. */
  readonly lastPaid?: RoundResult | null
  /** Newest first. */
  readonly feed: readonly FeedItem[]
  /** The latest buys and sells, newest first. */
  readonly trades: readonly TradeMark[]
  readonly volumeSol: number
  readonly paidOutSol: number
  /** Over every round there was, when `results` holds only the latest: how many wallets were paid, and the ten paid the most. */
  readonly paidWallets?: number
  readonly topPaid?: readonly { wallet: string; sol: number; round: number }[]
  readonly burnedTokens: number
  /** Creator fees so far, in SOL; what buybacks have spent of them; and what is set aside for the next buyback. */
  readonly feesSol: number
  /** SOL people gave to the pot. */
  readonly giftsSol?: number
  readonly burnSpentSol: number
  readonly burnOwedSol: number
  /** SOL that has to be set aside before the next buyback. Missing if this market never makes one. */
  readonly minBurnSol?: number
  /** A buyback is on its way: bought or being bought, and not burned yet. */
  readonly burning?: boolean
  /** The line, first to last. Live, it is the one 0:00 finds if the price stays. */
  ranked(): Ranked[]
  /** The line 0:00 would find if the round closed at `price`. */
  lineAt?(price: number): Ranked[]
  /** One holder by the same measure, when it is too far down to be in `ranked`. */
  judge?(holder: Holder): Verdict
  /** A wallet's latest market buys, oldest first (at most the last 8). Live mode reads them from the trade ledger. */
  buysOf(wallet: string): readonly { at: number; sol: number }[]
  /** The demo's named cast (Top Ticker, Paper Hands...). Live wallets have no persona. */
  wallet(address: string): { persona: PersonaKey } | undefined
  /** Live mode: where to ask about a wallet that isn't on the board. */
  walletUrl?(address: string): string
  /** The visitor's demo wallet, if they have one in this market. */
  readonly youAddress: string | null
  /** Wallets holding the token, when the view knows more holders than ranked() returns. */
  readonly holderCount?: number
  /** How many of them never sold or sent away a token, over every holder. */
  readonly neverSold?: number
  /** Board counts over every holder, when ranked() returns only the top of the board. */
  readonly counts?: { qualify: number; holding: number; profit: number }
  /** Wallets that aren't in line, by the rule that keeps them out, over every holder there ever was. */
  readonly blocked?: Blocked
}

/** Rounds with a result. The one that just ended isn't among them until it is known who gets paid. */
export const settledRounds = (m: Pick<MarketView, 'results'>): number => m.results[0]?.round ?? 0
/** How many rounds `results` goes back, when there were more. 0 when it holds them all. */
export const onlyLast = (m: Pick<MarketView, 'results'>): number => (settledRounds(m) > m.results.length ? m.results.length : 0)
/** The last round that paid somebody, however long ago. */
export const lastPaidOf = (m: Pick<MarketView, 'results' | 'lastPaid'>): RoundResult | null => m.results.find(r => r.winners.length > 0) ?? m.lastPaid ?? null
/** Tokens that exist now. */
export const supplyOf = (m: Pick<MarketView, 'supply'>): number => m.supply ?? TOKEN_SUPPLY
/** What the whole supply is worth at a price, in SOL. */
export const marketCap = (m: Pick<MarketView, 'supply' | 'price'>, price = m.price): number => price * supplyOf(m)
