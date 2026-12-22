import { LOT_MS, pruneLots } from '@/engine/ledger'
import type { Holder, RecentBuy } from '@/engine/types'
import type { LedgerEvent } from './parse'

export interface BuyMark {
  at: number
  sol: number
}

/** What a wallet's wins left on it. Payouts move SOL, not the token, so they are never in its events. */
export type Wins = Pick<Holder, 'lastWinRound' | 'paidSol'>

const NO_WINS: Wins = { lastWinRound: null, paidSol: 0 }

/** A holder as stored: the engine's Holder plus the buys charts mark. */
export interface StoredHolder extends Holder {
  /** Latest market buys, oldest first, at most 8. For charts; the rules use `recent`. */
  buys: BuyMark[]
  /** Tokens it ever sold or sent away. Votes count only what it bought beyond that (vote.ts). Missing means none, or a holder folded before this was kept. */
  gone?: number
  /** Slot of the newest event folded in. */
  slot: number
  /** How many events were folded. With `slot`, lets a store refuse a write from a staler fold. */
  n: number
}

export const BUY_MARKS = 8
/** How much of what it bought a wallet may move between its own token accounts, over its whole life. */
const OWN_MOVES_SHARE = 0.001

/**
 * Rebuild one wallet from all of its events. Order-independent and idempotent:
 * the same events always give the same holder, however and however often they
 * arrived. That is what makes webhook retries and backfills safe.
 *
 * The rules match engine/ledger.ts: buys add cost basis and form lots (one per
 * clock minute, capped from the `cap` that live/mature.ts stores on each buy
 * event), any sale or send disqualifies for good (so does moving tokens between
 * accounts of its own, while that comes to more than a speck of what it bought), received tokens add balance but no basis.
 *
 * The balance is the sum of what each transaction changed. The balance a
 * transaction shows is never taken as the wallet's own: it covers only the
 * token accounts that transaction touched, so a speck sent to a second account
 * would make a big holder look empty.
 *
 * `wins` (the last round won and the SOL paid over its life) can't be rebuilt
 * from the token's events: payouts are SOL transfers. The caller passes the
 * stored ones, and the store keeps its own on save (saveHolders, recordWins).
 */
export function foldWallet(wallet: string, events: readonly LedgerEvent[], wins: Wins = NO_WINS): StoredHolder {
  const sorted = events.filter(e => e.wallet === wallet).sort((a, b) => a.slot - b.slot || a.ix - b.ix)
  const h: StoredHolder = {
    wallet,
    balance: 0,
    bought: 0,
    spent: 0,
    firstBuyAt: null,
    sold: false,
    movedOut: false,
    gotTransfer: false,
    lastWinRound: wins.lastWinRound,
    gone: 0,
    recent: [],
    capCutSol: 0,
    paidSol: wins.paidSol ?? 0,
    buys: [],
    slot: 0,
    n: sorted.length,
  }
  const recent: RecentBuy[] = []
  let ownMoves = 0
  for (const e of sorted) {
    switch (e.kind) {
      case 'buy':
        h.bought += e.tokens
        h.spent += e.sol
        h.firstBuyAt ??= e.at
        h.buys.push({ at: e.at, sol: e.sol })
        addLot(recent, e)
        break
      case 'sell':
        h.sold = true
        h.soldSol = (h.soldSol ?? 0) + e.sol
        h.gone! += e.tokens
        break
      case 'out':
        if (e.own) ownMoves += e.tokens
        else {
          h.movedOut = true
          h.gone! += e.tokens
        }
        break
      case 'in':
        h.gotTransfer = true
        break
    }
    h.slot = Math.max(h.slot, e.slot)
  }
  // Tidying up a speck somebody sent to a second account is no way to sell a bag.
  if (ownMoves > h.bought * OWN_MOVES_SHARE) h.movedOut = true
  h.balance = Math.max(0, balanceOf(sorted))
  h.buys = h.buys.slice(-BUY_MARKS)
  Object.assign(h, pruneLots(recent, 0))
  return h
}

/**
 * What one wallet's events leave it with. A transaction that shows the wallet's
 * balances before and after says exactly what it changed, once, however many
 * events it holds; otherwise its events are added up. Sums don't depend on
 * order, so transactions that share a block need none.
 */
export function balanceOf(events: readonly LedgerEvent[]): number {
  const changes = new Map<string, number>()
  for (const e of events) {
    if (e.pre != null && e.post != null) changes.set(e.sig, e.post - e.pre)
    else changes.set(e.sig, (changes.get(e.sig) ?? 0) + (e.kind === 'buy' || e.kind === 'in' ? e.tokens : -e.tokens))
  }
  let sum = 0
  for (const change of changes.values()) sum += change
  // pump.fun tokens have six decimals: anything finer is rounding noise.
  return Math.round(sum * 1e6) / 1e6
}

/**
 * Like ledger.ts pushLot: a buy in the same clock minute as the newest lot joins
 * it. The lot is capped only when every buy in it carries a cap (mature.ts
 * gives them all the same one); otherwise it waits for the next maturation.
 */
function addLot(lots: RecentBuy[], e: LedgerEvent): void {
  const last = lots[lots.length - 1]
  if (last && Math.floor(last.at / LOT_MS) === Math.floor(e.at / LOT_MS)) {
    const cap = last.cap != null && e.cap != null ? e.cap : undefined
    lots[lots.length - 1] = { at: Math.max(last.at, e.at), tokens: last.tokens + e.tokens, sol: last.sol + e.sol, ...(cap != null ? { cap } : {}) }
  } else {
    lots.push({ at: e.at, tokens: e.tokens, sol: e.sol, ...(e.cap != null ? { cap: e.cap } : {}) })
  }
}
