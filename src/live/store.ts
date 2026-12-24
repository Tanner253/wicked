import type { PaidWinner } from '@/demo/market'
import type { Ballot } from '@/engine/ballot'
import type { PotSplit } from '@/engine/payout'
import type { PricePoint } from '@/engine/price'
import type { AuditMark, Held } from './audit'
import type { StoredHolder } from './fold'
import type { LedgerEvent } from './parse'
import type { TestPay } from './testpay'

/**
 * Where live mode keeps its state. MongoStore (mongo.ts) in production,
 * MemoryStore here for tests. Everything is scoped to one mint, so switching
 * NEXT_PUBLIC_TOKEN_MINT starts from a clean slate.
 */

export interface LiveMeta {
  /** Start of round 1, unix ms. */
  start: number
  /**
   * The round length rounds were numbered with when the meta was created.
   * Missing on metas from before it was stored. Rounds are numbered from
   * `start` in this many minutes, so a different TOPBLAST_LISTING
   * roundMinutes later would renumber them: settlement stops instead. A vote
   * can change it: vote.ts then moves `start` along, so no round is renumbered.
   * Below zero it means the same length on sealed books (lock.ts).
   */
  roundMinutes?: number
  /** Newest round with a final status. 0 before the first payout. */
  lastSettledRound: number
  /**
   * SOL in the payout wallet that belongs to holders: creator fees claimed so
   * far, less the burn shares and what has been paid out. Anything else in that
   * wallet (the creator's own SOL, the reserve, the platform
   * share when no platform wallet is set) is never counted, so it can
   * never be paid out by mistake.
   */
  potSol: number
  paidOutSol: number
  burnedTokens: number
  volumeSol: number
  firstPrice: number | null
  firstPriceAt: number | null
  lastPrice: number | null
  lastTradeAt: number | null
  /** Newest round whose payout has been taken out of potSol. */
  lastAccountedRound: number
  /** SOL set aside for buying the token back and burning it: from fees as they arrive, and from each payout. */
  burnOwedSol: number
  /** SOL spent on buybacks so far. */
  burnSpentSol: number
  /** Creator fees that have reached the payout wallet, before the burn share came off. */
  feesSol: number
  /** SOL people gave to the pot, all told. Not part of the fees. */
  giftsSol?: number
  /** Tokens bought back but not yet burned. */
  unburnedTokens: number
  /** A fee claim that was signed and maybe sent, not yet measured. */
  claim: PendingTx | null
  /** The last few claims already counted, newest first: a node standing still can have the very same one built again. */
  claimedSigs: string[]
  /** A buyback or burn that was signed and maybe sent, not yet measured. */
  burn: (PendingTx & { stage: 'buy' | 'burn'; sol: number; tokens: number }) | null
  /** The buyback whose tokens are still to be burned: its transaction and what it spent, for the record of the burn. */
  bought?: { sig: string; sol: number } | null
  /** Newest signature the backfill has seen. */
  backfillCursor: string | null
  /** Oldest signature the history import has reached, and whether it reached the start. */
  historyBefore: string | null
  /** Where the history walk stops: null for the token's first transaction, or the cursor before a gap. */
  historyUntil: string | null
  historyDone: boolean
  /** The import ran out of transactions before it reached the coin's first one: this RPC doesn't keep that far back. */
  historyShort: boolean
  /** Last chain sync started by a page view (only used when no webhook is set). */
  lastSyncAt: number
  /** Unclaimed creator fees, as last read from the chain, and when. Shown as part of the pot. */
  pendingFeesSol: number
  pendingFeesAt: number
  /** Fees read at the same time that are still too little to claim. Shown beside the pot, never as part of it. */
  smallFeesSol?: number
  /**
   * How far the ledger is known to be complete, unix ms: the last time a poll
   * listed the chain and everything it listed was stored. Only grows. A
   * webhook delivery never raises it, because it can't show that an earlier
   * delivery wasn't missed. Caps and settlement wait for it (mature.ts
   * INGEST_MARGIN_MS), so a gap can't freeze a cap or a close on a price that
   * had already moved.
   */
  ingestedUntil: number
  /** A slot no earlier than that moment. Balances read at it or later are from after it. */
  ingestedSlot: number
  /** Why the last fee claim could not be made, or null if it could. */
  claimError: string | null
  /** Last minute ping, and what it did. */
  lastTickAt: number
  lastTickNotes: string[]
  /** SOL in the payout wallet, and why no fees can reach it (null if they can), as last read from the chain. */
  walletSol: number | null
  feeRouteProblem: string | null
  /** The coin's fees go through a pump.fun fee split, so the chain doesn't say which wallet launched it. */
  feeShared: boolean
  walletCheckedAt: number
  /** What that wallet held beyond the pot and the buyback money when it was last read. Below zero, SOL the pot counts on is gone. */
  walletSpareSol: number | null
  /**
   * Creator fees someone else released (fees.ts). Every payout-wallet
   * transaction up to `feeCursor` (at `feeCursorSlot`) has been looked at; null
   * before the first look. While a walk is under way, `feeTop` is where it
   * started, `feeBefore` how far back it has got, and `feeWalkAt` when it began.
   */
  feeCursor: string | null
  feeCursorSlot: number
  feeTop: string | null
  feeTopSlot: number
  feeBefore: string | null
  feeWalkAt: number
  /** These books are pretend: kept by a practice run (practice.ts), so nothing may ever be paid from them. */
  practiceRun?: boolean
  /** The one real payout a practice run may make (testpay.ts). Written before it is sent, and never removed. */
  testPay?: TestPay | null
  /** Who signed the transaction the coin began in: its launcher, never shown in line or paid. Missing until the import reaches it. */
  launchers?: string[]
  /** Tokens that exist, as last read from the chain: burning makes it less than the billion every coin starts with. */
  supply?: { tokens: number; at: number }
  /** When round 1 really began, once a vote for another round length has moved `start`. */
  began?: number
  /** When a trade first went above the price payouts were paused under (lock.ts), and that price. */
  unlocked?: { above: number; at: number }
  /** The version of the site the scheduler called last, the only one that settles rounds (version.ts). */
  version?: string
  /** What the votes have changed (vote.ts): the rules since the last change that took effect. Missing or null until there is one. */
  voted?: Ballot | null
  /** A counted result waiting for its round to begin. */
  voteNext?: { ballot: Ballot; fromRound: number; decidedAt: number } | null
  /** The hour votes were last counted for. */
  voteCountedAt?: number
  /** The latest changes, newest first. */
  voteLog?: VoteChange[]
  /** How the last poll that had enough to fetch read its transactions, for the status page: any server may be asked. */
  reads?: { bulk: boolean; fault: string | null }
  /** The last check of the leaders' token accounts (audit.ts) ran out of time, so the next tick goes on with it. */
  auditBehind: boolean
}

/** A signed transaction, stored before sending so a retry resends it instead of signing a second one. */
export interface PendingTx {
  sig: string
  /** Base64 wire bytes. */
  raw: string
  lastValidBlockHeight: number
  sentAt: number
}

/** A change the votes made: from which round, and when that began. `from` is null if the listing's own rules weren't on the ballot. */
export interface VoteChange {
  at: number
  round: number
  from: Ballot | null
  to: Ballot
}

/** Somebody's latest vote. */
export interface VoteDoc {
  kind: 'holder' | 'crowd'
  /** The wallet, or a visitor's browser. */
  key: string
  ballot: Ballot
  /** When it was cast; for a wallet, the time it signed. */
  at: number
  /** A visitor's internet address, scrambled (vote.ts), as of its first vote. */
  from?: string
  /** A wallet's signature. */
  signature?: string
  /** When this wallet first voted. */
  since?: number
  /** What the chain said the wallet held, at its last few checks (vote.ts), newest first. A plain transfer never shows in the ledger. */
  checks?: BalanceCheck[]
}

export interface BalanceCheck {
  at: number
  held: number
}
/** Checks kept with a vote: a little over an hour's worth. */
export const CHECKS_KEPT = 5

/** `older`: a wallet's later vote is already in. `soon`: a visitor changed theirs a moment ago. `full`: their internet address has all the votes it gets. */
export type Cast = 'ok' | 'older' | 'soon' | 'full'
/** Visitors' votes kept from one internet address: enough for a household, not for a script. */
export const PER_ADDRESS = 3
/** How long a visitor waits before changing their vote. */
export const VOTE_AGAIN_MS = 3_000

/** Conditions for applyMeta. Each makes an update happen at most once. */
export interface MetaGuard {
  /** Only while lastAccountedRound is below this. */
  accountedBelow?: number
  /** Only while lastSettledRound is below this. */
  settledBelow?: number
  /** Only while the pending claim has this signature. */
  claimSig?: string
  /** Only while the pending burn has this signature. */
  burnSig?: string
  /** Only while no claim is pending. */
  noClaim?: boolean
  /** Only while this claim is not one of those already counted. */
  notClaimed?: string
  /** Only while no burn is pending. */
  noBurn?: boolean
  /** Only while no test payout was ever started. */
  noTestPay?: boolean
  /** Only while the test payout is this transaction. */
  testPaySig?: string
  /** Only while the announced vote result is the one decided then. */
  voteNextAt?: number
  /** Only while votes were last counted before this. */
  voteCountedBefore?: number
  /** Only while at least this much SOL is set aside for a buyback. */
  burnOwedAtLeast?: number
  /** Only while at least this many bought tokens wait to be burned. */
  unburnedAtLeast?: number
  /** Only while lastSyncAt is before this. */
  syncedBefore?: number
  /** Only while pendingFeesAt is before this. */
  feesCheckedBefore?: number
  /** Only while walletCheckedAt is before this. */
  walletCheckedBefore?: number
  /** Only while the walk over the payout wallet's transactions is here: feeCursor, and feeBefore. */
  feeWalk?: { cursor: string | null; before: string | null }
}

export type RoundStatus =
  /** Locked by a settler, nothing sent yet. */
  | 'settling'
  /** Payout transaction signed and stored, maybe sent. */
  | 'sending'
  | 'paid'
  /** Nobody qualified, or the pot was too small: it carries over. */
  | 'rollover'
  /** Payouts are switched off: a practice round (RoundDoc.practice). Nothing is sent and the pot carries over. */
  | 'paused'
  /** Nothing ran in time for this round: the pot carries over. */
  | 'missed'
  /** The payout could not be made: the pot carries over. */
  | 'failed'

export const FINAL_STATUSES: ReadonlySet<RoundStatus> = new Set(['paid', 'rollover', 'paused', 'missed', 'failed'])

export interface RoundDoc {
  round: number
  status: RoundStatus
  /** The round's 0:00, unix ms. */
  endsAt: number
  /** When it got its final status (for `paid`, when the chain confirmed it). */
  at: number
  lockId: string
  lockedAt: number
  attempts: number
  potBefore: number
  /** Token price at 0:00, SOL per token. */
  price: number
  split: PotSplit
  winners: PaidWinner[]
  /** The payout transaction, stored before it is sent so a retry can never pay twice. */
  tx: { sig: string; raw: string; lastValidBlockHeight: number; sentAt: number } | null
  error: string | null
  /** Who this round would have paid, had payouts been on. Never counted as paid anywhere. */
  practice?: { winners: PaidWinner[]; split: PotSplit } | null
  /** The rules it ran under, as far as votes can change them. Missing on older rounds, and under rules that aren't on the ballot. */
  ran?: Ballot
  /** Set when wallets were in line but the pot was still too small to pay: how many, and what it had to hold. */
  small?: { inLine: number; min: number }
  /** Set when wallets were in line for a full pot, but payouts were paused until a new all-time high (lock.ts): how many. */
  locked?: { inLine: number }
  /** What the leaders' token accounts held just after 0:00, by wallet. Read once, however often the round is tried (audit.ts). */
  held?: Record<string, Held>
  /** Fingerprint (sha256) of the round's published receipt. A paid round's transaction carries it in its memo. */
  receipt?: string | null
}

/** A finished burn: what a buyback bought, gone for good. */
export interface BurnDoc {
  /** The transaction that burned the tokens. */
  sig: string
  /** The one that bought them, and the SOL it spent. Null if that wasn't noted. */
  buy: { sig: string; sol: number } | null
  tokens: number
  at: number
}

export type NumericMeta = 'potSol' | 'paidOutSol' | 'burnedTokens' | 'volumeSol' | 'burnOwedSol' | 'burnSpentSol' | 'feesSol' | 'giftsSol' | 'unburnedTokens'

/** What the price did in one stretch of time: where it ended, and how high and low it went on the way. */
export interface Candle extends PricePoint {
  high: PricePoint
  low: PricePoint
}

export interface LiveStore {
  /** Reads the meta document, creating it with `start` (and the round length) if this is the first call. */
  meta(start: number, roundMinutes?: number): Promise<LiveMeta>
  /** The same, without creating it: reading a page or building the site must not start round 1. */
  peekMeta(): Promise<LiveMeta | null>
  setMeta(patch: Partial<LiveMeta>): Promise<void>
  incMeta(inc: Partial<Record<NumericMeta, number>>): Promise<void>
  /** Increments and sets in one atomic step, only if `guard` holds. True if it applied. */
  applyMeta(guard: MetaGuard, inc: Partial<Record<NumericMeta, number>>, set?: Partial<LiveMeta>): Promise<boolean>
  /** Inserts events, skipping ids already stored. Returns only the new ones. */
  insertEvents(events: readonly LedgerEvent[]): Promise<LedgerEvent[]>
  eventsOf(wallets: readonly string[]): Promise<LedgerEvent[]>
  /** Newest first. */
  recentEvents(limit: number): Promise<LedgerEvent[]>
  /**
   * The price of the last trade in each `bucketMs` slot (slots aligned to
   * multiples of bucketMs) for trades with `at` in [from, to], oldest first.
   * Worked out by the database, so only one point per slot is sent back.
   */
  pricePoints(from: number, to: number, bucketMs: number): Promise<PricePoint[]>
  /** The latest buys and sells, newest first. */
  recentTrades(limit: number): Promise<LedgerEvent[]>
  /** The last buy or sell at or before `at`, of at least `minSol` SOL when given. */
  lastTradeAt(at: number, minSol?: number): Promise<LedgerEvent | null>
  /**
   * Prices from every buy and sell with `at` in [from, to], grouped into
   * `bucketMs` slots (aligned to multiples of bucketMs): one point for each
   * slot whose trades add up to at least `minSol` SOL, at the slot's total SOL
   * over its total tokens, timed at its last trade. Oldest first. A lone dust
   * trade can't make a point, and a dump split into dust still adds up to one.
   * Worked out by the database in one query.
   */
  tradeBuckets(from: number, to: number, bucketMs: number, minSol: number): Promise<PricePoint[]>
  /**
   * The same prices for `slotMs` slots, summed up once more: one candle for
   * each `bucketMs` that had any, oldest first. This way a long stretch comes
   * back as a few hundred points that still hold its real top and bottom.
   */
  candles(from: number, to: number, slotMs: number, bucketMs: number, minSol: number): Promise<Candle[]>
  /** When the first buy or sell was, or null if there was none. */
  firstTradeAt(): Promise<number | null>
  /** Raises meta.ingestedUntil to `at`, and ingestedSlot to `slot`, if those are later. */
  noteIngested(at: number, slot?: number): Promise<void>
  /** Buys with no cap yet and `at` at or before `maturedBy`, oldest first, at most `limit`. */
  uncappedBuys(maturedBy: number, limit: number): Promise<LedgerEvent[]>
  /** Stores a cap on each buy event (see LedgerEvent.cap). */
  setCaps(caps: readonly { id: string; cap: number }[]): Promise<void>
  /** Signatures already processed, whether or not they touched a balance. */
  knownSignatures(sigs: readonly string[]): Promise<Set<string>>
  markSeen(sigs: readonly string[]): Promise<void>
  /** What has been checked on each token account (audit.ts). */
  auditMarks(accounts: readonly string[]): Promise<Map<string, AuditMark>>
  setAuditMarks(marks: ReadonlyMap<string, AuditMark>): Promise<void>
  /**
   * Saves folded holders, unless the stored one was folded from more. Keeps
   * each holder's lastWinRound and paidSol, which come from payouts, not from
   * the token's events.
   */
  saveHolders(holders: readonly StoredHolder[]): Promise<void>
  /** Every wallet that holds tokens or ever bought. */
  holders(): Promise<StoredHolder[]>
  /** Holders written at or after `since` (this server's clock), including ones that no longer hold. */
  holdersChangedSince(since: number): Promise<StoredHolder[]>
  holderCount(): Promise<number>
  /**
   * Records a paid round on each winner: lastWinRound becomes `round` and
   * `sol` is added to paidSol. Only for a winner whose lastWinRound is below
   * `round`, so a retried confirmation never counts a payout twice (rounds are
   * recorded in order).
   */
  recordWins(winners: readonly { wallet: string; sol: number }[], round: number): Promise<void>
  rounds(limit: number): Promise<RoundDoc[]>
  /** The latest rounds that paid somebody, newest first. */
  paidRounds(limit: number): Promise<RoundDoc[]>
  /** The latest rounds that paid this wallet, newest first. */
  roundsPaying(wallet: string, limit: number): Promise<RoundDoc[]>
  /** Notes a finished burn. The same one again changes nothing. */
  saveBurn(burn: BurnDoc): Promise<void>
  /** The latest burns, newest first. */
  burns(limit: number): Promise<BurnDoc[]>
  round(n: number): Promise<RoundDoc | null>
  /** Inserts a round if absent. False if it already exists. */
  insertRound(doc: RoundDoc): Promise<boolean>
  /** Updates a round if its status (and lock and transaction, when given) still match. */
  updateRound(n: number, patch: Partial<RoundDoc>, guard?: RoundGuard): Promise<boolean>
  /** Keeps a round's receipt text under its fingerprint. Never overwritten: a rebuilt payout has its own. */
  saveReceipt(n: number, sha: string, json: string): Promise<void>
  receipt(n: number, sha: string): Promise<string | null>
  /**
   * Stores a vote in place of the voter's last one. An internet address has
   * PER_ADDRESS fixed places for visitors, each taken in one step, so any
   * number of votes at once can't fill more.
   */
  castVote(vote: VoteDoc): Promise<Cast>
  holderVotes(): Promise<VoteDoc[]>
  /** Adds what the chain says these voters hold to their votes. */
  addChecks(held: ReadonlyMap<string, number>, at: number): Promise<void>
  /** Visitors' votes, added up by ballot. */
  crowdVotes(): Promise<{ ballot: Ballot; count: number }[]>
  /** Claims an alert so it is sent once, by one instance. False if it was already claimed. */
  claimAlert(key: string): Promise<boolean>
  /** Gives a claimed alert back when it could not be delivered. */
  releaseAlert(key: string): Promise<void>
}

export interface RoundGuard {
  status?: readonly RoundStatus[]
  lockId?: string
  /** Only while the round's payout is this transaction. */
  txSig?: string
}

export type { PricePoint }

export const emptyMeta = (start: number, roundMinutes?: number): LiveMeta => ({
  start,
  ...(roundMinutes ? { roundMinutes } : {}),
  lastSettledRound: 0,
  potSol: 0,
  paidOutSol: 0,
  burnedTokens: 0,
  volumeSol: 0,
  firstPrice: null,
  firstPriceAt: null,
  lastPrice: null,
  lastTradeAt: null,
  lastAccountedRound: 0,
  burnOwedSol: 0,
  burnSpentSol: 0,
  feesSol: 0,
  giftsSol: 0,
  unburnedTokens: 0,
  claim: null,
  claimedSigs: [],
  burn: null,
  backfillCursor: null,
  historyBefore: null,
  historyUntil: null,
  historyDone: false,
  historyShort: false,
  lastSyncAt: 0,
  pendingFeesSol: 0,
  pendingFeesAt: 0,
  ingestedUntil: 0,
  ingestedSlot: 0,
  claimError: null,
  lastTickAt: 0,
  lastTickNotes: [],
  walletSol: null,
  feeRouteProblem: null,
  feeShared: false,
  walletCheckedAt: 0,
  walletSpareSol: null,
  feeCursor: null,
  feeCursorSlot: 0,
  feeTop: null,
  feeTopSlot: 0,
  feeBefore: null,
  feeWalkAt: 0,
  auditBehind: false,
})

export function metaGuardHolds(meta: LiveMeta, guard: MetaGuard): boolean {
  if (guard.accountedBelow != null && !(meta.lastAccountedRound < guard.accountedBelow)) return false
  if (guard.settledBelow != null && !(meta.lastSettledRound < guard.settledBelow)) return false
  if (guard.claimSig != null && meta.claim?.sig !== guard.claimSig) return false
  if (guard.burnSig != null && meta.burn?.sig !== guard.burnSig) return false
  if (guard.noClaim && meta.claim != null) return false
  if (guard.notClaimed != null && meta.claimedSigs?.includes(guard.notClaimed)) return false
  if (guard.noBurn && meta.burn != null) return false
  if (guard.noTestPay && meta.testPay != null) return false
  if (guard.testPaySig != null && meta.testPay?.tx.sig !== guard.testPaySig) return false
  if (guard.voteNextAt != null && meta.voteNext?.decidedAt !== guard.voteNextAt) return false
  if (guard.voteCountedBefore != null && (meta.voteCountedAt ?? 0) >= guard.voteCountedBefore) return false
  if (guard.burnOwedAtLeast != null && !(meta.burnOwedSol >= guard.burnOwedAtLeast)) return false
  if (guard.unburnedAtLeast != null && !(meta.unburnedTokens >= guard.unburnedAtLeast)) return false
  if (guard.syncedBefore != null && !(meta.lastSyncAt < guard.syncedBefore)) return false
  if (guard.feesCheckedBefore != null && !(meta.pendingFeesAt < guard.feesCheckedBefore)) return false
  if (guard.walletCheckedBefore != null && !(meta.walletCheckedAt < guard.walletCheckedBefore)) return false
  if (guard.feeWalk && ((meta.feeCursor ?? null) !== guard.feeWalk.cursor || (meta.feeBefore ?? null) !== guard.feeWalk.before)) return false
  return true
}

const newestFirst = (a: LedgerEvent, b: LedgerEvent) => b.slot - a.slot || b.ix - a.ix
const isTrade = (e: LedgerEvent) => e.kind === 'buy' || e.kind === 'sell'
const clone = <T>(x: T): T => structuredClone(x)

/** In-memory store for tests and local runs. */
export class MemoryStore implements LiveStore {
  private metaDoc: LiveMeta | null = null
  readonly events = new Map<string, LedgerEvent>()
  readonly holderDocs = new Map<string, StoredHolder>()
  readonly roundDocs = new Map<number, RoundDoc>()

  async eventCount(limit = Infinity) {
    return Math.min(this.events.size, limit + 1)
  }
  async meta(start: number, roundMinutes?: number) {
    this.metaDoc ??= emptyMeta(start, roundMinutes)
    return clone(this.metaDoc)
  }
  async peekMeta() {
    return clone(this.metaDoc)
  }
  async setMeta(patch: Partial<LiveMeta>) {
    if (!this.metaDoc) throw new Error('meta not created')
    Object.assign(this.metaDoc, clone(patch))
  }
  async incMeta(inc: Partial<Record<NumericMeta, number>>) {
    if (!this.metaDoc) throw new Error('meta not created')
    for (const [k, v] of Object.entries(inc) as [NumericMeta, number][]) this.metaDoc[k] += v
  }
  async applyMeta(guard: MetaGuard, inc: Partial<Record<NumericMeta, number>>, set: Partial<LiveMeta> = {}) {
    if (!this.metaDoc) throw new Error('meta not created')
    if (!metaGuardHolds(this.metaDoc, guard)) return false
    // No await between the check and the writes: as in MongoDB, it is one step.
    void this.incMeta(inc)
    void this.setMeta(set)
    return true
  }
  async insertEvents(events: readonly LedgerEvent[]) {
    const added: LedgerEvent[] = []
    for (const e of events) {
      if (this.events.has(e.id)) continue
      this.events.set(e.id, clone(e))
      added.push(e)
    }
    return added
  }
  async eventsOf(wallets: readonly string[]) {
    const set = new Set(wallets)
    return [...this.events.values()].filter(e => set.has(e.wallet)).map(clone)
  }
  async recentEvents(limit: number) {
    return [...this.events.values()].sort(newestFirst).slice(0, limit).map(clone)
  }
  async pricePoints(from: number, to: number, bucketMs: number) {
    const trades = [...this.events.values()].filter(e => isTrade(e) && e.tokens > 0 && e.at >= from && e.at <= to).sort((a, b) => -newestFirst(a, b))
    const last = new Map<number, LedgerEvent>()
    for (const t of trades) last.set(Math.floor(t.at / bucketMs), t)
    return [...last.values()].map(t => ({ at: t.at, price: t.sol / t.tokens }))
  }
  async recentTrades(limit: number) {
    return [...this.events.values()].filter(e => isTrade(e) && e.tokens > 0).sort((a, b) => b.at - a.at || newestFirst(a, b)).slice(0, limit).map(clone)
  }
  async lastTradeAt(at: number, minSol?: number) {
    const hit = [...this.events.values()].filter(e => isTrade(e) && e.at <= at && (minSol == null || e.sol >= minSol)).sort(newestFirst)[0]
    return hit ? clone(hit) : null
  }
  async tradeBuckets(from: number, to: number, bucketMs: number, minSol: number) {
    const slots = new Map<number, { at: number; sol: number; tokens: number }>()
    for (const e of this.events.values()) {
      if (!isTrade(e) || !(e.tokens > 0) || e.at < from || e.at > to) continue
      const k = Math.floor(e.at / bucketMs)
      const b = slots.get(k) ?? { at: e.at, sol: 0, tokens: 0 }
      slots.set(k, { at: Math.max(b.at, e.at), sol: b.sol + e.sol, tokens: b.tokens + e.tokens })
    }
    return [...slots.entries()]
      .filter(([, b]) => b.sol >= minSol)
      .sort(([a], [b]) => a - b)
      .map(([, b]) => ({ at: b.at, price: b.sol / b.tokens }))
  }
  async candles(from: number, to: number, slotMs: number, bucketMs: number, minSol: number) {
    const out = new Map<number, Candle>()
    for (const p of await this.tradeBuckets(from, to, slotMs, minSol)) {
      const k = Math.floor(p.at / bucketMs)
      const c = out.get(k) ?? { ...p, high: p, low: p }
      out.set(k, { ...p, high: p.price >= c.high.price ? p : c.high, low: p.price < c.low.price ? p : c.low })
    }
    return [...out.values()]
  }
  async firstTradeAt() {
    const at = [...this.events.values()].filter(e => isTrade(e) && e.tokens > 0).map(e => e.at)
    return at.length ? at.reduce((a, b) => Math.min(a, b)) : null
  }
  async noteIngested(at: number, slot = 0) {
    if (!this.metaDoc) throw new Error('meta not created')
    this.metaDoc.ingestedUntil = Math.max(this.metaDoc.ingestedUntil ?? 0, at)
    this.metaDoc.ingestedSlot = Math.max(this.metaDoc.ingestedSlot ?? 0, slot)
  }
  async uncappedBuys(maturedBy: number, limit: number) {
    return [...this.events.values()]
      .filter(e => e.kind === 'buy' && e.cap == null && e.at <= maturedBy)
      .sort((a, b) => a.at - b.at)
      .slice(0, limit)
      .map(clone)
  }
  async setCaps(caps: readonly { id: string; cap: number }[]) {
    for (const { id, cap } of caps) {
      const e = this.events.get(id)
      if (e) e.cap = cap
    }
  }
  readonly seen = new Set<string>()
  async knownSignatures(sigs: readonly string[]) {
    return new Set(sigs.filter(s => this.seen.has(s)))
  }
  async markSeen(sigs: readonly string[]) {
    for (const s of sigs) this.seen.add(s)
  }
  private readonly audited = new Map<string, AuditMark>()
  async auditMarks(accounts: readonly string[]) {
    return new Map(accounts.filter(a => this.audited.has(a)).map(a => [a, clone(this.audited.get(a)!)]))
  }
  async setAuditMarks(marks: ReadonlyMap<string, AuditMark>) {
    for (const [account, mark] of marks) this.audited.set(account, clone(mark))
  }
  async saveHolders(holders: readonly StoredHolder[]) {
    for (const h of holders) {
      const prev = this.holderDocs.get(h.wallet)
      if (prev && (prev.slot > h.slot || (prev.slot === h.slot && prev.n > h.n))) continue
      this.holderDocs.set(h.wallet, { ...clone(h), lastWinRound: prev?.lastWinRound ?? h.lastWinRound, paidSol: prev?.paidSol ?? h.paidSol ?? 0 })
      this.touched.set(h.wallet, Date.now())
    }
  }
  private readonly touched = new Map<string, number>()
  async holdersChangedSince(since: number) {
    return [...this.holderDocs.values()].filter(h => (this.touched.get(h.wallet) ?? 0) >= since).map(clone)
  }
  async holders() {
    return [...this.holderDocs.values()].filter(h => h.balance > 0 || h.bought > 0).map(clone)
  }
  async holderCount() {
    return [...this.holderDocs.values()].filter(h => h.balance > 0).length
  }
  async recordWins(winners: readonly { wallet: string; sol: number }[], round: number) {
    for (const { wallet, sol } of winners) {
      const h = this.holderDocs.get(wallet)
      if (!h || (h.lastWinRound != null && h.lastWinRound >= round)) continue
      h.lastWinRound = round
      h.paidSol = (h.paidSol ?? 0) + sol
      this.touched.set(wallet, Date.now())
    }
  }
  async rounds(limit: number) {
    return [...this.roundDocs.values()].sort((a, b) => b.round - a.round).slice(0, limit).map(clone)
  }
  async paidRounds(limit: number) {
    return [...this.roundDocs.values()].filter(r => r.status === 'paid').sort((a, b) => b.round - a.round).slice(0, limit).map(clone)
  }
  async roundsPaying(wallet: string, limit: number) {
    return (await this.paidRounds(Number.POSITIVE_INFINITY)).filter(r => r.winners.some(w => w.wallet === wallet)).slice(0, limit)
  }
  private burnDocs = new Map<string, BurnDoc>()
  async saveBurn(burn: BurnDoc) {
    if (!this.burnDocs.has(burn.sig)) this.burnDocs.set(burn.sig, clone(burn))
  }
  async burns(limit: number) {
    return [...this.burnDocs.values()].sort((a, b) => b.at - a.at).slice(0, limit).map(clone)
  }
  async round(n: number) {
    const r = this.roundDocs.get(n)
    return r ? clone(r) : null
  }
  async insertRound(doc: RoundDoc) {
    if (this.roundDocs.has(doc.round)) return false
    this.roundDocs.set(doc.round, clone(doc))
    return true
  }
  async updateRound(n: number, patch: Partial<RoundDoc>, guard?: RoundGuard) {
    const r = this.roundDocs.get(n)
    if (!r) return false
    if (guard?.status && !guard.status.includes(r.status)) return false
    if (guard?.lockId && r.lockId !== guard.lockId) return false
    if (guard?.txSig && r.tx?.sig !== guard.txSig) return false
    Object.assign(r, clone(patch))
    return true
  }
  private readonly receipts = new Map<string, string>()
  async saveReceipt(n: number, sha: string, json: string) {
    if (!this.receipts.has(`${n}:${sha}`)) this.receipts.set(`${n}:${sha}`, json)
  }
  async receipt(n: number, sha: string) {
    return this.receipts.get(`${n}:${sha}`) ?? null
  }
  readonly votes = new Map<string, VoteDoc>()
  async castVote(vote: VoteDoc): Promise<Cast> {
    if (vote.kind === 'crowd') return this.castCrowd(vote)
    const id = `holder:${vote.key}`
    const before = this.votes.get(id)
    if ((before?.at ?? 0) >= vote.at) return 'older'
    this.votes.set(id, clone({ since: vote.at, ...before, ...vote }))
    return 'ok'
  }
  private castCrowd(vote: VoteDoc): Cast {
    const mine = [...this.votes.values()].find(v => v.kind === 'crowd' && v.key === vote.key)
    if (mine) {
      if (mine.at > vote.at - VOTE_AGAIN_MS) return 'soon'
      Object.assign(mine, { ballot: clone(vote.ballot), at: vote.at })
      return 'ok'
    }
    for (let place = 0; place < PER_ADDRESS; place++) {
      const id = `crowd:${vote.from}:${place}`
      if (this.votes.has(id)) continue
      this.votes.set(id, clone(vote))
      return 'ok'
    }
    return 'full'
  }
  async addChecks(held: ReadonlyMap<string, number>, at: number) {
    for (const [wallet, tokens] of held) {
      const vote = this.votes.get(`holder:${wallet}`)
      if (vote) vote.checks = [{ at, held: tokens }, ...(vote.checks ?? [])].slice(0, CHECKS_KEPT)
    }
  }
  async holderVotes() {
    return [...this.votes.values()].filter(v => v.kind === 'holder').map(clone)
  }
  async crowdVotes() {
    const sums = new Map<string, { ballot: Ballot; count: number }>()
    for (const { kind, ballot } of this.votes.values()) {
      if (kind !== 'crowd') continue
      const id = `${ballot.winners}:${ballot.split}:${ballot.roundMinutes}:${ballot.minPot}`
      sums.set(id, { ballot: clone(ballot), count: (sums.get(id)?.count ?? 0) + 1 })
    }
    return [...sums.values()]
  }
  private readonly alerts = new Set<string>()
  async claimAlert(key: string) {
    if (this.alerts.has(key)) return false
    this.alerts.add(key)
    return true
  }
  async releaseAlert(key: string) {
    this.alerts.delete(key)
  }
}
