import type { TradeMark } from '@/data/view'
import type { RoundResult } from '@/demo/market'
import { lotCut } from '@/engine/ledger'
import { splitFees, splitPot } from '@/engine/payout'
import type { Rules } from '@/engine/rules'
import type { Holder } from '@/engine/types'
import { closeWindow, twap } from '@/engine/price'
import { rankAtZero, type Ranked } from '@/engine/ranking'
import { handsOf } from '@/lib/hands'
import { blockedBy, type Blocked } from '@/lib/why'
import { firstRoundStart, roundAt, roundEnd } from './clock'
import type { BuyMark, StoredHolder } from './fold'
import { isLocked } from './lock'
import { matureLots, withMatured } from './mature'
import { isWallet } from './parse'
import { neverSent } from './practice'
import { closeOf } from './prices'
import { FINAL_STATUSES, type LiveStore, type RoundDoc, type RoundStatus } from './store'
import { changeOf, clockNow, type Clock } from './vote'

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
  /** Its latest buys, for the chart. */
  buys: BuyMark[]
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
  /** What takes the place of `start` and `rules` at `at`, once a vote has decided it, so every browser switches at 0:00 by itself. */
  next?: Clock & { at: number }
  /** SOL the next payout would split: claimed fees carried in the wallet, plus fees not yet claimed, all less the burn share. */
  pot: number
  /** SOL on its way to the pot: its part of fees that are still too little to claim. No payout can count on it yet. */
  comingSol?: number
  /** Last trade price, for showing. */
  price: number
  /**
   * What the round would close at if it ended now: the time-weighted average
   * over the last `rules.closeWindowMinutes`. The board is ranked at this
   * price, the same way settlement ranks at 0:00.
   */
  closePrice: number
  /**
   * What the round will close at if the price stays: the part of the closing
   * window that has passed at its real prices, the rest at the last one. The
   * line shown, its counts and everybody's place are ranked at this, so a dip
   * shows who it puts in line at once.
   */
  zeroPrice?: number
  startPrice: number
  /** Tokens that exist now. Missing until the chain has been asked. */
  supply?: number
  /** Trade prices, oldest first: every few seconds over the last hour, every few minutes for the five hours before it. */
  prices: { at: number; price: number }[]
  /** Newest first. */
  results: LiveResult[]
  /** The last round that paid somebody, when it is longer ago than `results` goes. Null if there never was one. */
  lastPaid?: LiveResult | null
  /** A payout in progress, from 0:00 until it confirms. */
  stage: { round: number; status: 'settling' | 'sending'; sig: string | null } | null
  volumeSol: number
  paidOutSol: number
  /** Over every round, not only the ones sent: how many wallets were paid, and the ten paid the most. */
  paidWallets?: number
  topPaid?: { wallet: string; sol: number; round: number }[]
  burnedTokens: number
  /** Creator fees so far, what buybacks have spent of them, and what is set aside for the next one. */
  feesSol: number
  /** SOL people gave to the pot. */
  giftsSol: number
  burnSpentSol: number
  burnOwedSol: number
  /** What has to be set aside before a buyback. */
  minBurnSol?: number
  /** A buyback is on its way: bought or being bought, and not burned yet. */
  burning?: true
  holderCount: number
  /** How many of them never sold or sent away a token, with a bag big enough to be paid. */
  neverSold?: number
  /** The deepest holders, in the order 0:00 would find them if the price stays. */
  holders: Holder[]
  /** Counted over every holder, not only the ones sent. */
  counts: { qualify: number; holding: number; profit: number }
  /** Every wallet that ever held the coin and isn't in line, by the first rule it doesn't meet. */
  blocked: Blocked
  /** The latest buys and sells, newest first. */
  trades: TradeMark[]
  /** Latest buys of the holders who could be in line soonest (the highest average buys that never sold), and of recent winners. */
  buys: Record<string, BuyMark[]>
  payouts: 'on' | 'paused'
  /** Payouts are paused until the price has been above this, SOL per token. Missing when they aren't. */
  until?: number
  /** When a new high switched payouts back on, until the first one since. */
  openedAt?: number
  /** SOL a pot must hold to be paid out. */
  minPot: number
  historyDone: boolean
  /** A practice run's one real payout, once the chain confirmed it. */
  testPay?: { round: number; sol: number; sig: string; wallets: number }
}

const BOARD = 100
const WITH_BUYS = 24
const RESULTS = 12
const TRADES = 60
/** The last hour, close up. */
const RECENT_MS = 60 * 60_000
const RECENT_BUCKET_MS = 15_000
/** Before that, back far enough to look into past rounds. */
const HISTORY_MS = 6 * 60 * 60_000
const HISTORY_BUCKET_MS = 150_000
/** The history hardly changes, so it is read from the store this often, not on every request. */
const HISTORY_REUSE_MS = 5 * 60_000
/** Extra time a buy stays in a holder's `recent`, in case the browser's clock runs a little behind the server's. */
const FRESH_MARGIN_MS = 60_000

export interface SnapshotInput {
  mint: string
  rules: Rules
  now: number
  payoutsOn: boolean
  /** The price a new high has to beat before payouts are on (lock.ts). */
  payoutsOver?: number | null
  minPot?: number
  minBurnSol?: number
  /** Wallets never shown or paid: the payout and platform wallets, the coin's creator and any the operator excluded. */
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
    ...(h.soldSol ? { soldSol: sig(h.soldSol) } : {}),
  }
}

interface PriceHistory {
  builtAt: number
  until: number
  points: { at: number; price: number }[]
}
const histories = new WeakMap<LiveStore, PriceHistory>()

/** One point per bucket (its last trade), ready to send. */
async function pointsBetween(store: LiveStore, from: number, to: number, bucket: number): Promise<{ at: number; price: number }[]> {
  return (await store.pricePoints(from, to, bucket)).map(p => ({ at: p.at, price: sig(p.price) }))
}

/** Prices for the chart: a coarse history that is kept for a few minutes, then everything since in detail. */
async function chartPrices(store: LiveStore, now: number): Promise<{ at: number; price: number }[]> {
  let past = histories.get(store)
  if (!past || now - past.builtAt > HISTORY_REUSE_MS || now < past.builtAt) {
    const from = now - HISTORY_MS
    const until = now - RECENT_MS
    const [before, points] = await Promise.all([store.lastTradeAt(from), pointsBetween(store, from, until, HISTORY_BUCKET_MS)])
    // The price going in, so the line starts at the left edge.
    if (before && before.tokens > 0 && points[0]?.at !== from) points.unshift({ at: from, price: sig(before.sol / before.tokens) })
    past = { builtAt: now, until, points }
    histories.set(store, past)
  }
  return [...past.points, ...(await pointsBetween(store, past.until + 1, now, RECENT_BUCKET_MS))]
}

const marksOf = (h: StoredHolder | undefined): BuyMark[] => (h?.buys ?? []).map(b => ({ at: b.at, sol: sig(b.sol) }))

/** Payouts one answer lists: far more than there are. If there ever were more, the oldest would be left out. */
export const MOST_PAID = 300

/** A settled round as the site shows it. */
export function toResult(d: RoundDoc): LiveResult {
  const paid = d.status === 'paid'
  return {
    round: d.round,
    at: paid ? d.at : d.endsAt,
    potBefore: d.potBefore,
    ...(d.price > 0 ? { price: sig(d.price) } : {}),
    // Only a confirmed payout has winners; a failed one paid nobody, so its whole pot carried.
    split: paid ? d.split : splitPot(d.potBefore, 0),
    winners: paid ? d.winners : [],
    status: d.status as FinalStatus,
    sig: paid && !neverSent(d.tx?.sig) ? (d.tx?.sig ?? null) : null,
    ...(d.practice ? { practice: d.practice } : {}),
    receipt: d.receipt ?? null,
    ...(d.ran ? { ran: d.ran } : {}),
    ...(d.small ? { small: d.small } : {}),
    ...(d.locked ? { locked: d.locked } : {}),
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
    buys: marksOf(holder),
  }
}

export async function buildSnapshot(store: LiveStore, input: SnapshotInput): Promise<Standing> {
  const { now } = input
  const meta = await store.meta(firstRoundStart(now, input.rules.roundMinutes), input.rules.roundMinutes)
  const { rules, start } = clockNow(input.rules, meta, now)
  const change = changeOf(input.rules, meta)
  const locked = isLocked(input.payoutsOver, meta)
  const round = roundAt(now, start, rules.roundMinutes)

  const [given, docs, close, latest, prices] = await Promise.all([
    input.holders ?? store.holders(),
    store.rounds(RESULTS + 2),
    closeOf(store, rules, now, meta.lastPrice),
    store.recentTrades(TRADES),
    chartPrices(store, now),
  ])
  // Rounded as sent, so the browser ranks at exactly the price the server did.
  const closePrice = sig(close.price)
  const endsAt = roundEnd(round, start, rules.roundMinutes)
  const zeroPrice = sig(twap(close.points, ...closeWindow(endsAt, rules)) ?? close.price)
  // Cap lots that matured since the last look, so the board counts them as settlement will.
  const stored = withMatured(given, await matureLots(store, rules, now, given, meta.ingestedUntil))

  const price = meta.lastPrice ?? 0
  // Fees not claimed yet are split the way they will be when they are.
  const pending = splitFees(meta.pendingFeesSol, rules)
  const pot = Math.max(0, meta.potSol + pending.pot)
  const coming = splitFees(meta.smallFeesSol ?? 0, rules).pot
  const exclude = new Set([...input.exclude, ...(meta.launchers ?? [])])
  const holderCount = stored.filter(h => h.balance > 0 && !exclude.has(h.wallet)).length
  const everyone = rankAtZero(
    stored.filter(h => !exclude.has(h.wallet)),
    // Buys that turn old enough before 0:00 have no cap yet: the chart's prices give it, here and in the browser alike.
    { price: zeroPrice, pot, now, round, twap: (from, to) => twap(prices, from, to) },
    endsAt,
    rules,
  )
  const holding = everyone.filter(r => r.holder.balance > 0)
  const counts = {
    qualify: holding.filter(r => r.verdict.eligible).length,
    holding: holding.filter(r => r.verdict.checks.find(c => !c.ok)?.id === 'held').length,
    profit: holding.filter(r => (r.verdict.drawdownPct ?? 0) > 0).length,
  }
  const blocked = blockedBy(everyone)
  // Whoever still holds comes first: those who sold everything would crowd holders off the list.
  const board = [...holding, ...everyone.filter(r => r.holder.balance <= 0)].slice(0, BOARD)
  const byWallet = new Map(stored.map(h => [h.wallet, h]))
  const buys: Record<string, BuyMark[]> = {}
  // By what they paid, so the next dip's line has its buys on the chart too.
  const near = holding
    .filter(r => !r.holder.sold && !r.holder.movedOut && r.holder.balance >= rules.minBalance && r.holder.bought > 0)
    .sort((a, b) => b.holder.spent / b.holder.bought - a.holder.spent / a.holder.bought)
  for (const row of near.slice(0, WITH_BUYS)) buys[row.holder.wallet] = marksOf(byWallet.get(row.holder.wallet))

  const paid = stored.filter(h => (h.paidSol ?? 0) > 0 && !exclude.has(h.wallet)).sort((a, b) => b.paidSol! - a.paidSol!)
  const results = docs.filter(d => FINAL_STATUSES.has(d.status)).slice(0, RESULTS).map(toResult)
  // A past winner can be looked into on the chart, so its buys come along too.
  for (const r of results) for (const w of r.practice?.winners ?? r.winners) buys[w.wallet] ??= marksOf(byWallet.get(w.wallet))
  const paidBefore = results.some(r => r.winners.length > 0) ? undefined : meta.paidOutSol > 0 ? (await store.paidRounds(1))[0] : null
  const paidAt = (results.find(r => r.winners.length > 0) ?? paidBefore)?.at ?? 0
  const openedAt = input.payoutsOn && input.payoutsOver != null && !locked && meta.unlocked && meta.unlocked.at > paidAt ? meta.unlocked.at : null
  const open = docs.find(d => !FINAL_STATUSES.has(d.status) && d.endsAt <= now)
  const due = roundEnd(round - 1, start, rules.roundMinutes)
  const stage =
    open && (open.status === 'settling' || open.status === 'sending')
      ? { round: open.round, status: open.status, sig: neverSent(open.tx?.sig) ? null : (open.tx?.sig ?? null) }
      : round > 1 && meta.lastSettledRound < round - 1 && now - due < 10 * 60_000
        ? { round: round - 1, status: 'settling' as const, sig: null }
        : null

  const freshFrom = now - rules.minHoldMinutes * 60_000 - FRESH_MARGIN_MS
  const snapshot: LiveSnapshot = {
    v: 1,
    mint: input.mint,
    serverNow: now,
    start,
    rules,
    ...(change && now < change.at ? { next: { at: change.at, start: change.start, rules: change.rules } } : {}),
    pot,
    price,
    closePrice,
    zeroPrice,
    startPrice: meta.firstPrice ?? price,
    ...(meta.supply ? { supply: Math.round(meta.supply.tokens) } : {}),
    prices,
    results,
    ...(paidBefore === undefined ? {} : { lastPaid: paidBefore && toResult(paidBefore) }),
    stage,
    volumeSol: meta.volumeSol,
    paidOutSol: meta.paidOutSol,
    ...(coming > 0 ? { comingSol: sig(coming) } : {}),
    paidWallets: paid.length,
    topPaid: paid.slice(0, 10).map(h => ({ wallet: h.wallet, sol: sig(h.paidSol!), round: h.lastWinRound ?? 0 })),
    burnedTokens: meta.burnedTokens,
    feesSol: sig((meta.feesSol ?? 0) + pending.pot + pending.burn),
    giftsSol: sig(meta.giftsSol ?? 0),
    burnSpentSol: sig(meta.burnSpentSol ?? 0),
    burnOwedSol: sig(meta.burnOwedSol + pending.burn),
    minBurnSol: input.minBurnSol,
    // A crumb left over from rounding isn't a burn in progress.
    ...(meta.burn || meta.unburnedTokens > 1 ? { burning: true as const } : {}),
    holderCount,
    neverSold: handsOf(stored, rules.minBalance, w => exclude.has(w) || !isWallet(w)).length,
    holders: board.map(r => toHolder(byWallet.get(r.holder.wallet) ?? (r.holder as StoredHolder), freshFrom)),
    counts,
    blocked,
    // Trade ids are `signature:n`: the end of one is enough to tell sixty trades apart.
    trades: latest.map(t => ({ id: t.id.slice(-14), at: t.at, wallet: t.wallet, side: t.kind as 'buy' | 'sell', sol: sig(t.sol) })),
    buys,
    payouts: input.payoutsOn && !locked ? 'on' : 'paused',
    ...(input.payoutsOn && locked ? { until: input.payoutsOver! } : {}),
    ...(openedAt != null ? { openedAt } : {}),
    minPot: Math.max(input.minPot ?? 0, rules.minPotSol),
    historyDone: meta.historyDone,
    ...(meta.testPay?.state === 'paid'
      ? { testPay: { round: meta.testPay.round, sol: sig(meta.testPay.winners.reduce((t, w) => t + w.lamports, 0) / 1e9), sig: meta.testPay.tx.sig, wallets: meta.testPay.winners.length } }
      : {}),
  }
  return { snapshot, rows: new Map(everyone.map(r => [r.holder.wallet, r])), stored: byWallet, excluded: exclude, freshFrom }
}
