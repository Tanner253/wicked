import { DEFAULT_RULES, type Rules } from './rules'
import type { Holder, RecentBuy, Trade } from './types'

/**
 * The holder ledger, folded one event at a time.
 *
 * Every function is pure: it returns a new Holder and never mutates its input,
 * so the same code runs in the demo, in tests, and over a live event stream.
 */

/** Buys in the same clock minute make one lot, so a bot can't grow a holder without limit. */
export const LOT_MS = 60_000

/**
 * A capped lot leaves Holder.recent once it is this much older than the
 * wallet's newest lot; its cut moves into `capCutSol`. It must stay well above
 * Rules.minHoldMinutes plus how late a round can settle (10 minutes), so a lot
 * dropped from the list is always one the rules count as matured anyway.
 */
export const RECENT_WINDOW_MS = 60 * 60_000

/** SOL of a lot that its cap keeps from counting. */
export const lotCut = (lot: RecentBuy): number => (lot.cap == null ? 0 : Math.max(0, lot.sol - lot.tokens * lot.cap))

/** What a lot paid per token. */
export const lotPrice = (lot: RecentBuy): number => (lot.tokens > 0 ? lot.sol / lot.tokens : 0)

/**
 * Adds a buy to `lots` in place: into the newest lot when both fall in the same
 * clock minute and that lot has no cap yet, else as a new lot. A merged lot is
 * timed at its last buy, which can only make it mature later, never sooner.
 */
export function pushLot(lots: RecentBuy[], buy: { at: number; tokens: number; sol: number }): void {
  const last = lots[lots.length - 1]
  if (last && last.cap == null && Math.floor(last.at / LOT_MS) === Math.floor(buy.at / LOT_MS)) {
    lots[lots.length - 1] = { at: Math.max(last.at, buy.at), tokens: last.tokens + buy.tokens, sol: last.sol + buy.sol }
  } else {
    lots.push({ at: buy.at, tokens: buy.tokens, sol: buy.sol })
  }
}

/**
 * Drops capped lots more than RECENT_WINDOW_MS older than the newest lot, and
 * adds their cut to `capCutSol`. An uncapped lot is never dropped: until its
 * cap is known, what it counts for isn't.
 */
export function pruneLots(lots: readonly RecentBuy[], capCutSol: number): { recent: RecentBuy[]; capCutSol: number } {
  const newest = lots.reduce((max, l) => Math.max(max, l.at), Number.NEGATIVE_INFINITY)
  const recent: RecentBuy[] = []
  let cut = capCutSol
  for (const lot of lots) {
    if (lot.cap != null && lot.at <= newest - RECENT_WINDOW_MS) cut += lotCut(lot)
    else recent.push(lot)
  }
  return { recent, capCutSol: cut }
}

export function newHolder(wallet: string): Holder {
  return {
    wallet,
    balance: 0,
    bought: 0,
    spent: 0,
    firstBuyAt: null,
    sold: false,
    movedOut: false,
    gotTransfer: false,
    lastWinRound: null,
    recent: [],
    capCutSol: 0,
    paidSol: 0,
  }
}

export function applyTrade(h: Holder, t: Trade): Holder {
  if (t.wallet !== h.wallet) throw new Error(`trade ${t.id} is for ${t.wallet}, not ${h.wallet}`)
  if (!(t.tokens > 0) || !(t.sol >= 0)) return h
  if (t.side === 'buy') {
    const lots = [...(h.recent ?? [])]
    pushLot(lots, t)
    return {
      ...h,
      balance: h.balance + t.tokens,
      bought: h.bought + t.tokens,
      spent: h.spent + t.sol,
      firstBuyAt: h.firstBuyAt ?? t.at,
      ...pruneLots(lots, h.capCutSol ?? 0),
    }
  }
  // Any sale disqualifies the wallet for good: the pot is for people who held.
  // The lots stay as they are: a seller can never win again anyway.
  return { ...h, balance: Math.max(0, h.balance - t.tokens), sold: true, soldSol: (h.soldSol ?? 0) + t.sol }
}

/**
 * Caps every lot whose window [at, at + minHoldMinutes] has closed by `now`,
 * at the time-weighted average price over that window (or at what it paid,
 * when `twapOf` has no price for it), then prunes. Returns `h` itself when no
 * lot needed a cap. Live mode does the same from stored trades (live/mature.ts).
 */
export function matureHolder(h: Holder, now: number, twapOf: (from: number, to: number) => number | null, rules: Rules = DEFAULT_RULES): Holder {
  const hold = rules.minHoldMinutes * 60_000
  const lots = h.recent
  if (!lots?.some(l => l.cap == null && l.at + hold <= now)) return h
  const capped = lots.map(l => (l.cap == null && l.at + hold <= now ? { ...l, cap: twapOf(l.at, l.at + hold) ?? lotPrice(l) } : l))
  return { ...h, ...pruneLots(capped, h.capCutSol ?? 0) }
}

/** A wallet-to-wallet transfer. The sender is out; the receiver gains tokens but no cost basis. */
export function applyTransfer(from: Holder, to: Holder, tokens: number): [Holder, Holder] {
  if (!(tokens > 0)) return [from, to]
  return [
    { ...from, balance: Math.max(0, from.balance - tokens), movedOut: true },
    { ...to, balance: to.balance + tokens, gotTransfer: true },
  ]
}

/**
 * A round's payout to this wallet: `sol` SOL (what winners get) and any
 * `tokens`. Records the win and adds `sol` to `paidSol`; cost basis and flags
 * are untouched. Live mode records the same in its store (recordWins).
 */
export function applyReward(h: Holder, tokens: number, round: number, sol = 0): Holder {
  return { ...h, balance: h.balance + Math.max(0, tokens), lastWinRound: round, paidSol: (h.paidSol ?? 0) + Math.max(0, sol) }
}
