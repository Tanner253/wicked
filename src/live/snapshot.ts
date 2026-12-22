import type { RoundResult } from '@/demo/market'
import { lotCut } from '@/engine/ledger'
import { splitPot } from '@/engine/payout'
import type { Rules } from '@/engine/rules'
import type { Holder } from '@/engine/types'
import { rank, type Ranked } from '@/engine/ranking'
import { roundAt, roundEnd, roundMs } from './clock'
import type { BuyMark, StoredHolder } from './fold'
import { matureLots, withMatured } from './mature'
import { isWallet } from './parse'
import { closingPrice } from './prices'
import { FINAL_STATUSES, type LiveStore, type RoundDoc, type RoundStatus } from './store'

/**
 * What the site shows for the live token, in one response. The browser polls
 * it every few seconds (the CDN answers most of those), and builds the same
 * MarketView the demo provides from it.
 */

export type FinalStatus = Exclude<RoundStatus, 'settling' | 'sending'>

export interface LiveResult extends RoundResult {
  status: FinalStatus
  /** The payout transaction, for a paid round. */
  sig: string | null
}

/** One wallet's standing, for the lookup. */
export interface WalletAnswer {
  wallet: string
  serverNow: number
  /** The wallet as the rules see it, or null if it never held the coin. */
  holder: Holder | null
  /** Its place in line, or null if it isn't in line. */
  place: number | null
  /** Never paid, whatever it holds: the coin's creator, the team, the payout wallet. */
  excluded: boolean
  /** An address only a program can sign for, like a multisig or a trading bot's vault. Never a holder here. */
  program: boolean
}

/** Every holder ranked, plus the snapshot pages get. Kept in server memory only. */
export interface Standing {
  snapshot: LiveSnapshot
  rows: Map<string, Ranked>
  stored: Map<string, StoredHolder>
  excluded: ReadonlySet<string>
  freshFrom: number
}

export interface LiveSnapshot {
  v: 1
  mint: string
  /** Server clock when this was built, unix ms. */
  serverNow: number
  start: number
  rules: Rules
  /** SOL the next payout would split: claimed fees carried in the wallet, plus fees not yet claimed. */
  pot: number
  /** Last trade price, for showing. */
  price: number
  /**
   * What the round would close at if it ended now: the time-weighted average
   * over the last `rules.closeWindowMinutes`. The board is ranked at this
   * price, the same way settlement ranks at 0:00.
   */
  closePrice: number
  startPrice: number
  /** Trade prices over the last hour (longer if the first wallet in line bought earlier), oldest first. */
  prices: { at: number; price: number }[]
  /** Newest first. */
  results: LiveResult[]
  /** A payout in progress, from 0:00 until it confirms. */
  stage: { round: number; status: 'settling' | 'sending'; sig: string | null } | null
  volumeSol: number
  paidOutSol: number
  burnedTokens: number
  holderCount: number
  /** The deepest holders, by the board's order at serverNow. */
  holders: Holder[]
  /** Counted over every holder, not only the ones sent. */
  counts: { qualify: number; holding: number; profit: number }
  /** Latest buys of the first few holders on the board. */
  buys: Record<string, BuyMark[]>
  payouts: 'on' | 'paused'
  historyDone: boolean
}

const BOARD = 100
const WITH_BUYS = 12
const RESULTS = 12
const PRICE_BUCKET_MS = 5_000
const MAX_POINTS = 240
const WINDOW_MS = 60 * 60_000
const MAX_WINDOW_MS = 6 * 60 * 60_000
/** Extra time a buy stays in a holder's `recent`, in case the browser's clock runs a little behind the server's. */
const FRESH_MARGIN_MS = 60_000

export interface SnapshotInput {
  mint: string
  rules: Rules
  now: number
  payoutsOn: boolean
  /** Wallets never shown or paid: the payout and platform wallets. */
  exclude: readonly string[]
  /** Every holder, when the caller keeps them cached; read from the store otherwise. */
  holders?: readonly StoredHolder[]
}

/** Six significant digits: plenty for prices and SOL, and a much smaller response. */
const sig = (n: number) => (Number.isFinite(n) && n !== 0 ? Number(n.toPrecision(6)) : n)

/**
 * A holder as the browser gets it. The browser runs the same rules, so it needs
 * the lots still too new to count. Only those: a lot that has matured by
 * `freshFrom` stays matured as the browser's clock moves on, so what its cap
 * cut is folded into `capCutSol`. A holder with fresh lots or cut SOL keeps
 * exact totals, so its counted numbers come out as the server's do.
 */
function toHolder(h: StoredHolder, freshFrom: number): Holder {
  const lots = h.recent ?? []
  const recent = lots.filter(l => l.at > freshFrom)
  const capCutSol = lots.reduce((s, l) => (l.at > freshFrom ? s : s + lotCut(l)), h.capCutSol ?? 0)
  const exact = recent.length > 0 || capCutSol > 0
  return {
    wallet: h.wallet,
    balance: Math.round(h.balance),
    bought: exact ? h.bought : Math.round(h.bought),
    spent: exact ? h.spent : sig(h.spent),
    firstBuyAt: h.firstBuyAt,
    sold: h.sold,
    movedOut: h.movedOut,
    gotTransfer: h.gotTransfer,
    lastWinRound: h.lastWinRound,
    ...(recent.length ? { recent: recent.map(l => ({ at: l.at, tokens: l.tokens, sol: l.sol, ...(l.cap != null ? { cap: l.cap } : {}) })) } : {}),
    ...(capCutSol > 0 ? { capCutSol } : {}),
    // Exact, so the browser's remaining loss matches the server's.
    ...(h.paidSol ? { paidSol: h.paidSol } : {}),
  }
}

/** A settled round as the site shows it. */
export function toResult(d: RoundDoc): LiveResult {
  const paid = d.status === 'paid'
  return {
    round: d.round,
    at: paid ? d.at : d.endsAt,
    potBefore: d.potBefore,
    // Only a confirmed payout has winners; a failed one paid nobody, so its whole pot carried.
    split: paid ? d.split : splitPot(d.potBefore, 0),
    winners: paid ? d.winners : [],
    status: d.status as FinalStatus,
    sig: paid ? (d.tx?.sig ?? null) : null,
    ...(d.practice ? { practice: d.practice } : {}),
    receipt: d.receipt ?? null,
  }
}

/** One wallet's place and facts, from a standing already worked out. */
export function standOf(s: Standing, wallet: string): WalletAnswer {
  const holder = s.stored.get(wallet)
  return {
    wallet,
    serverNow: s.snapshot.serverNow,
    holder: holder ? toHolder(holder, s.freshFrom) : null,
    place: s.rows.get(wallet)?.place ?? null,
    excluded: s.excluded.has(wallet),
    program: !isWallet(wallet),
  }
}

export async function buildSnapshot(store: LiveStore, input: SnapshotInput): Promise<Standing> {
  const { rules, now } = input
  const meta = await store.meta(Math.floor(now / roundMs(rules.roundMinutes)) * roundMs(rules.roundMinutes), rules.roundMinutes)
  const round = roundAt(now, meta.start, rules.roundMinutes)

  const [given, docs, close] = await Promise.all([
    input.holders ?? store.holders(),
    store.rounds(RESULTS + 2),
    closingPrice(store, rules, now, meta.lastPrice),
  ])
  // Rounded as sent, so the browser ranks at exactly the price the server did.
  const closePrice = sig(close)
  // Cap lots that matured since the last look, so the board counts them as settlement will.
  const stored = withMatured(given, await matureLots(store, rules, now, given, meta.ingestedUntil))

  const price = meta.lastPrice ?? 0
  const pot = Math.max(0, meta.potSol + meta.pendingFeesSol)
  const exclude = new Set(input.exclude)
  const holderCount = stored.filter(h => h.balance > 0 && !exclude.has(h.wallet)).length
  const everyone = rank(
    stored.filter(h => !exclude.has(h.wallet)),
    { price: closePrice, pot, now, round },
    rules,
  )
  const holding = everyone.filter(r => r.holder.balance > 0)
  const counts = {
    qualify: holding.filter(r => r.verdict.eligible).length,
    holding: holding.filter(r => r.verdict.checks.find(c => !c.ok)?.id === 'held').length,
    profit: holding.filter(r => (r.verdict.drawdownPct ?? 0) > 0).length,
  }
  const board = everyone.slice(0, BOARD)
  const byWallet = new Map(stored.map(h => [h.wallet, h]))
  const buys: Record<string, BuyMark[]> = {}
  for (const row of board.slice(0, WITH_BUYS)) buys[row.holder.wallet] = (byWallet.get(row.holder.wallet)?.buys ?? []).map(b => ({ at: b.at, sol: sig(b.sol) }))

  // The chart covers the last hour, or back to the first-in-line wallet's earliest buy (up to six hours).
  const firstBuy = buys[board[0]?.holder.wallet ?? '']?.[0]?.at ?? now
  const windowStart = Math.max(now - MAX_WINDOW_MS, Math.min(now - WINDOW_MS, firstBuy - 5 * 60_000))
  const bucket = Math.max(PRICE_BUCKET_MS, Math.ceil((now - windowStart) / MAX_POINTS))
  const [inWindow, before] = await Promise.all([store.pricePoints(windowStart, now, bucket), store.lastTradeAt(windowStart)])

  // One point per bucket (its last trade), starting from the price at the window's left edge.
  const points: { at: number; price: number }[] = []
  if (before && before.tokens > 0) points.push({ at: windowStart, price: sig(before.sol / before.tokens) })
  for (const t of inWindow) {
    const p = { at: t.at, price: sig(t.price) }
    const last = points[points.length - 1]
    if (last && Math.floor(last.at / bucket) === Math.floor(p.at / bucket)) points[points.length - 1] = p
    else points.push(p)
  }

  const results = docs.filter(d => FINAL_STATUSES.has(d.status)).slice(0, RESULTS).map(toResult)
  const open = docs.find(d => !FINAL_STATUSES.has(d.status) && d.endsAt <= now)
  const due = roundEnd(round - 1, meta.start, rules.roundMinutes)
  const stage =
    open && (open.status === 'settling' || open.status === 'sending')
      ? { round: open.round, status: open.status, sig: open.tx?.sig ?? null }
      : round > 1 && meta.lastSettledRound < round - 1 && now - due < 10 * 60_000
        ? { round: round - 1, status: 'settling' as const, sig: null }
        : null

  const freshFrom = now - rules.minHoldMinutes * 60_000 - FRESH_MARGIN_MS
  const snapshot: LiveSnapshot = {
    v: 1,
    mint: input.mint,
    serverNow: now,
    start: meta.start,
    rules,
    pot,
    price,
    closePrice,
    startPrice: meta.firstPrice ?? price,
    prices: points,
    results,
    stage,
    volumeSol: meta.volumeSol,
    paidOutSol: meta.paidOutSol,
    burnedTokens: meta.burnedTokens,
    holderCount,
    holders: board.map(r => toHolder(byWallet.get(r.holder.wallet) ?? (r.holder as StoredHolder), freshFrom)),
    counts,
    buys,
    payouts: input.payoutsOn ? 'on' : 'paused',
    historyDone: meta.historyDone,
  }
  return { snapshot, rows: new Map(everyone.map(r => [r.holder.wallet, r])), stored: byWallet, excluded: exclude, freshFrom }
}
