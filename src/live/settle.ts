import type { PaidWinner } from '@/demo/market'
import { ballotOf } from '@/engine/ballot'
import { RENT_EXEMPT_SOL, splitFees, splitPot, tooSmall, type PotSplit } from '@/engine/payout'
import { rank, type Ranked } from '@/engine/ranking'
import { buildReceipt, fingerprint, receiptMemo, type DropReason } from '@/engine/receipt'
import type { Rules } from '@/engine/rules'
import { auditAccounts, type Held } from './audit'
import type { SignatureSource } from './backfill'
import { firstRoundStart, lastEndedRound, roundEnd } from './clock'
import { errorText } from './errors'
import { creditOf } from './fees'
import type { StoredHolder } from './fold'
import { INGEST_MARGIN_MS, matureAll, matureLots } from './mature'
import { isProgram } from './parse'
import { isLocked, openLock } from './lock'
import { closeOf } from './prices'
import { FINAL_STATUSES, type BurnDoc, type LiveMeta, type LiveStore, type PendingTx, type RoundDoc, type RoundStatus } from './store'
import { applyVote, changeOf, clockNow, rulesNow } from './vote'

/**
 * Pays each round at 0:00.
 *
 * The order of operations is what keeps money safe:
 * 0. Nothing starts until the coin's whole history is imported and a poll has
 *    shown the ledger complete past 0:00 (meta.ingestedUntil), so the line, the
 *    close and the caps see every trade.
 * 1. A round is locked by inserting its document; only the lock holder works on it.
 * 2. Creator fees are claimed and the SOL that actually arrived is added to the
 *    pot, less the part that is set aside to buy the token back and burn it.
 * 3. Lots whose hold window has closed are capped (mature.ts), the closing
 *    price is the average over the round's last minutes, and the line is
 *    ranked at 0:00. The leaders' own token accounts are then checked on chain
 *    (audit.ts), because a plain transfer never shows up on the coin's list. A
 *    wallet that sent tokens away, or holds less than its ledger says, is out.
 *    The round waits a few minutes for that check; a wallet that still can't be
 *    checked keeps its place and its share stays in the pot, so burying someone
 *    in spam never moves anybody else up. No winner is paid more than it is
 *    still down: its counted loss less everything it was paid before.
 * 4. The round's receipt is published, then one transaction pays every winner
 *    (and the platform share) with the receipt's fingerprint in its memo. The
 *    burn share isn't sent: it is set aside in the payout wallet. The payout is
 *    signed and stored BEFORE it is sent. A retry finds it and resends the same
 *    bytes, so a round can never be paid twice, and the pot is debited exactly
 *    once. A new one is signed only after the old one is proven never to have
 *    paid, and only by whoever still holds that same transaction.
 * 5. The round shows as paid only when the chain confirms it, and each winner's
 *    payout is added to its paidSol once (recordWins).
 *
 * With payouts off, a round runs steps 0, 1 and 3 and records who it would have
 * paid (RoundDoc.practice). It claims, sends and debits nothing.
 *
 * While payouts are paused until a new high (lock.ts), a round runs steps 0 to 3
 * and leaves its receipt, but sends nothing: the pot carries over.
 *
 * Buyback-and-burn runs separately (runBurn), so a slow swap never delays winners.
 */

export type TxState = 'confirmed' | 'failed' | 'expired' | 'pending'

export interface SignedTx {
  sig: string
  raw: string
  lastValidBlockHeight: number
}

/** What settlement needs from Solana. chain.ts implements it; tests fake it. */
export interface Chain {
  /** The payout wallet. */
  readonly payer: string
  /** The coin's creator wallet, never paid out to. Null if the coin has none; throws if it can't be read. */
  coinCreator(): Promise<string | null>
  walletSol(): Promise<number>
  /** Creator fees not yet claimed (an estimate, for display). */
  pendingFeesSol(): Promise<number>
  /** The same, with the part that is still too little to claim beside it. */
  feesWaiting?(): Promise<{ claimable: number; small: number }>
  /** A signed fee claim, or null when there is too little to claim. `fault` says why the fees themselves can't be claimed, when only stray SOL can. */
  buildClaim(): Promise<(SignedTx & { fault?: string }) | null>
  buildPayout(transfers: readonly { to: string; lamports: number }[], memo: string): Promise<SignedTx>
  /** A swap of that much SOL for the coin that is burned ($WICK). Throws if a trial run shows it bringing fewer than `minTokens`. */
  buildBuyback(lamports: number, minTokens: number): Promise<SignedTx>
  buildBurn(tokens: number): Promise<SignedTx>
  /**
   * Sends (or resends) a signed transaction and waits up to `timeoutMs` for the
   * outcome. 'failed' and 'expired' are final: the chain says it failed, or it
   * can never land. Anything less is 'pending'.
   */
  send(tx: PendingTx, timeoutMs: number): Promise<TxState>
  /** SOL a confirmed transaction added to the payout wallet, its fee added back. Null if it can't be read yet. */
  solReceived(sig: string): Promise<number | null>
  /** Tokens a confirmed transaction added to the payout wallet. Null if it can't be read yet. */
  tokensReceived(sig: string): Promise<number | null>
  /** What each wallet holds, in which token accounts (empty ones too), and the slot that was read at: never before `atLeast`. */
  tokenBalances(wallets: readonly string[], atLeast: number): Promise<Map<string, Held>> // Without the ones it couldn't read.
  /** Those that can't be sent SOL. One of them in a payout would fail it for everyone. */
  cannotReceive(wallets: readonly string[]): Promise<Set<string>>
}

export interface SettleConfig {
  payoutsEnabled: boolean
  /** Nothing is paid until the price has been above this, SOL per token (lock.ts). */
  payoutsOver?: number | null
  /** Wallets never paid (TOPBLAST_EXCLUDE), on top of the payer, the platform wallet and the coin's creator. */
  excludeWallets?: string[]
  minPayoutSol: number
  platformWallet: string | null
  burnEnabled: boolean
  minBurnSol: number
  /** Most SOL one buyback spends. The rest waits for the next one: a big one moves a thin market, and somebody else pockets the difference. */
  maxBuySol?: number
  reserveSol: number
  /** The chain is a stand-in that sends nothing (practice.ts). Receipts say so. */
  practiceRun?: boolean
}

export interface SettleDeps {
  /** The token's mint, for its receipts. */
  mint: string
  store: LiveStore
  chain: Chain | null
  /** Reads transactions, to check the leaders' token accounts. Nobody is paid without it. */
  rpc: SignatureSource | null
  rules: Rules
  config: SettleConfig
  now?: () => number
  /** More wallets never paid, read for each round: a listing's team, and other listings' payout wallets. If they can't be read, the round waits. */
  neverPaid?: () => Promise<readonly string[]>
  /** What the burned coin costs, SOL per token, when it isn't this coin. Throws while that isn't known: no buyback goes out unchecked. */
  burnPrice?: () => Promise<number>
}

export interface SettleReport {
  /** Newest round that has ended. */
  due: number
  notes: string[]
  /** The newest round is waiting for its trades to be stored, so nothing changed. */
  waiting?: boolean
  /** Something went wrong that trying again may fix. */
  retry?: boolean
}

const LOCK_MS = 90_000
const SEND_WAIT_MS = 30_000
const VERIFY_BATCH = 8
/** Most transactions looked up, and time spent, on the leaders' token accounts in one try. The next try goes on from there. */
const AUDIT_FETCH = 2_000
const AUDIT_MS = 12_000
/** How long after 0:00 a round waits for those accounts to be read, and for transactions the RPC doesn't seem to have. */
const AUDIT_WAIT_MS = 6 * 60_000
const STUCK_WAIT_MS = 60_000
/** Payouts signed for one round before it is given up, if the chain keeps refusing them. */
const MAX_ATTEMPTS = 3
/** SOL of waiting fees worth a claim between rounds: thousands of times what the claim costs. */
const CLAIM_BETWEEN_SOL = 0.05
/** None is started this close to a round's end, so none is on its way when the round makes its own. */
const CLAIM_QUIET_MS = 90_000
/** Counted claims to remember. A round held back on a busy coin has sent up to 24. */
const CLAIMS_REMEMBERED = 100
/** Past this, an unpaid round is given up and its pot carries over. */
const GIVE_UP_MS = 10 * 60_000
/** With payouts off, how long a round waits for a complete ledger before it ends without a practice result. */
const PRACTICE_WAIT_MS = 5 * 60_000

/** How long a round waits for a buyback to be counted, when the wallet seems not to cover the pot. */
const BURN_COUNT_MS = 3 * 60_000

const lamports = (sol: number) => Math.floor(sol * 1e9)
const randomId = () => Math.random().toString(36).slice(2) + Date.now().toString(36)

function blankRound(rules: Rules, round: number, status: RoundStatus, endsAt: number, now: number, lockId = ''): RoundDoc {
  const ran = ballotOf(rules)
  return {
    round,
    status,
    endsAt,
    at: now,
    lockId,
    lockedAt: now,
    attempts: 1,
    potBefore: 0,
    price: 0,
    split: splitPot(0, 0),
    winners: [],
    tx: null,
    error: null,
    ...(ran ? { ran } : {}),
  }
}

/**
 * True when the listing's round length differs from the one this token's
 * rounds were numbered with. Settling then would pay the wrong rounds.
 */
export const roundLengthChanged = (meta: Pick<LiveMeta, 'roundMinutes'>, roundMinutes: number) =>
  meta.roundMinutes !== undefined && Math.abs(meta.roundMinutes) !== roundMinutes

export async function settleDue(d: SettleDeps): Promise<SettleReport> {
  const now = d.now?.() ?? Date.now()
  const listing = d.rules
  const notes: string[] = []
  for (;;) {
    const meta = await d.store.meta(firstRoundStart(now, listing.roundMinutes), listing.roundMinutes)
    const rules = rulesNow(listing, meta)
    if (roundLengthChanged(meta, rules.roundMinutes)) {
      notes.push(`rounds started at ${Math.abs(meta.roundMinutes!)} minutes but the listing now says ${rules.roundMinutes}: not settling`)
      return { due: meta.lastSettledRound, notes }
    }
    // Every round below is one the votes in place hold for. Those a pending change is for come after it is in place.
    const change = changeOf(listing, meta)
    const clock = clockNow(listing, meta, now)
    const due = lastEndedRound(now, clock.start, clock.rules.roundMinutes)
    const last = change ? Math.min(due, change.round - 1) : due
    for (let r = meta.lastSettledRound + 1; r <= last; r++) {
      const outcome = await settleRound({ ...d, rules }, meta, r, r === due, now, notes)
      if (outcome === 'waiting') return { due, notes, waiting: true }
      if (outcome === 'retry') return { due, notes, retry: true }
      if (outcome !== 'done') return { due, notes }
    }
    if (last === due) return { due, notes }
    // More rounds have ended since the change began. If it can't be put in place now, another server is at it.
    const applied = await applyVote(d.store, listing, now)
    if (applied.length === 0) return { due, notes }
    notes.push(...applied)
  }
}

type Outcome = 'done' | 'busy' | 'retry' | 'waiting'

async function settleRound(d: SettleDeps, meta: LiveMeta, r: number, latest: boolean, now: number, notes: string[]): Promise<Outcome> {
  const { store } = d
  const endsAt = roundEnd(r, meta.start, d.rules.roundMinutes)
  const doc = await store.round(r)

  if (doc && FINAL_STATUSES.has(doc.status)) {
    await markSettled(store, r)
    return 'done'
  }

  // A payout was signed earlier: finish that one, never sign another.
  if (doc?.status === 'sending' && doc.tx) {
    if (!d.chain) return 'retry'
    notes.push(`round ${r}: resuming payout ${doc.tx.sig}`)
    return afterSend(d, doc, await d.chain.send(doc.tx, SEND_WAIT_MS), now, notes)
  }

  // An older round nobody paid in time. Only the newest ended round is paid.
  if (!latest) {
    const missed = { ...blankRound(d.rules, r, 'missed', endsAt, now), potBefore: meta.potSol, split: splitPot(meta.potSol, 0) }
    const recorded = doc ? await store.updateRound(r, { status: 'missed', at: now }, { status: ['settling'] }) : await store.insertRound(missed)
    // Somebody took it, or signed its payout, since it was read: that one must be finished, not passed over.
    if (!recorded) return 'busy'
    await markSettled(store, r)
    notes.push(`round ${r}: missed, pot carried over`)
    return 'done'
  }

  // The line needs the coin's whole history (a sale from before live mode was switched on still
  // rules a wallet out), and the close and the last lots' caps need every trade up to 0:00. Wait
  // for a poll to show both rather than pay on a partial ledger. If that never comes, the round
  // is missed when the next one ends and the pot carries over.
  const paying = d.config.payoutsEnabled && d.chain != null
  const complete = meta.historyDone && (meta.ingestedUntil ?? 0) >= endsAt + INGEST_MARGIN_MS
  if (!complete && (paying || now < endsAt + PRACTICE_WAIT_MS)) {
    notes.push(`round ${r}: waiting for ${meta.historyDone ? 'trades up to 0:00 to be stored' : 'older trades to be imported'}`)
    return 'waiting'
  }

  // Take the lock.
  const lockId = randomId()
  let attempts = 1
  if (!doc) {
    if (!(await store.insertRound(blankRound(d.rules, r, 'settling', endsAt, now, lockId)))) return 'busy'
  } else {
    if (now - doc.lockedAt < LOCK_MS) return 'busy'
    attempts = doc.attempts + 1
    if (!(await store.updateRound(r, { lockId, lockedAt: now, attempts }, { status: ['settling'], lockId: doc.lockId }))) return 'busy'
  }

  const finish = async (status: RoundStatus, patch: Partial<RoundDoc>, note: string): Promise<Outcome> => {
    // Without the lock, whoever took it over finishes the round.
    if (!(await store.updateRound(r, { status, at: now, ...patch }, { status: ['settling'], lockId }))) return 'busy'
    await markSettled(store, r)
    notes.push(`round ${r}: ${note}`)
    return 'done'
  }

  if (!complete) {
    const pot = (await store.meta(meta.start)).potSol
    return finish('paused', { potBefore: pot, split: splitPot(pot, 0) }, 'payouts are off and the ledger is not complete, pot carried over')
  }

  try {
    const chain = d.chain
    // A claim that can't go through now only delays the claim: the round still pays from the pot it has.
    if (paying) await claimFees(d, chain!, meta.start, now, notes)

    const m = await store.meta(meta.start)
    // Practice claims nothing, so it counts the fees still waiting to be claimed, less their burn share.
    let pot = paying ? m.potSol : m.potSol + splitFees(m.pendingFeesSol, d.rules).pot
    if (paying) {
      // The pot can never be more than the wallet actually holds for it.
      const available = Math.max(0, (await chain!.walletSol()) - d.config.reserveSol - m.burnOwedSol)
      if (pot > available + 1e-9) {
        // A buyback that landed but isn't counted yet makes the wallet look short of what it just spent. Counting it takes seconds.
        if (m.burn?.stage === 'buy' && now - endsAt < BURN_COUNT_MS) throw new Error('a buyback is still being counted')
        // This round only. The balance may come from a node that hasn't seen the latest claim, and
        // storing it would shrink the pot for good. If SOL really is gone, health.ts says so.
        notes.push(`round ${r}: pot ${pot} is more than the wallet can cover, capped at ${available}`)
        pot = available
      }
    }

    // Paused until a new high: the round is worked out, and its pot stays where it is.
    const high = paying ? await openLock(store, d.config.payoutsOver, m, now) : { meta: m, note: null }
    if (high.note) notes.push(high.note)
    const locked = paying && isLocked(d.config.payoutsOver, high.meta, endsAt)

    // A time-weighted close: a dump (or pump) in the final seconds can't set it.
    const { price, points } = await closeOf(store, d.rules, endsAt, m.lastPrice)
    // If the creator can't be read this throws, and the round is tried again: never pay without knowing who it is.
    const creator = chain ? await chain.coinCreator() : null
    // With a fee split the coin's creator is the split's own account, so nothing else says who launched it.
    if (paying && creator && isProgram(creator) && !d.config.excludeWallets?.length && !m.launchers?.length) {
      throw new Error('TOPBLAST_EXCLUDE is empty, so the wallet that launched the coin could be paid. Set it to that wallet')
    }
    const exclude = new Set([chain?.payer, d.config.platformWallet, creator, ...(m.launchers ?? []), ...(d.config.excludeWallets ?? []), ...((await d.neverPaid?.()) ?? [])].filter(Boolean))
    // Cap every lot that matured, then read the holders. They are read after 0:00, but
    // judging them at endsAt leaves later buys fresh, so those can't deepen a loss.
    await matureAll(store, d.rules, now, m.ingestedUntil)
    let all = await store.holders()
    if ((await matureLots(store, d.rules, now, all, m.ingestedUntil)).length > 0) all = await store.holders()
    const judge = (holders: readonly StoredHolder[]) => rank(holders.filter(h => !exclude.has(h.wallet) && !isProgram(h.wallet)), { price, pot, now: endsAt, round: r }, d.rules)
    const { ranked, winners, dropped } = await verifiedWinners(locked ? { ...d, chain: null } : d, judge, all, { r, endsAt, lockId, held: doc?.held ?? {}, minSlot: m.ingestedSlot ?? 0 }, now, notes)

    // Nobody is paid more than it is still down (its counted loss less what it was paid before), and a
    // wallet that couldn't be checked is paid nothing. Either way the rest stays in the pot.
    const unchecked = new Set(dropped.filter(x => x.why === 'unchecked').map(x => x.wallet))
    const split = splitFor(d.config, splitPot(pot, winners.length, d.rules, winners.map(x => (unchecked.has(x.holder.wallet) ? 0 : x.verdict.lossSol))))
    const due: PaidWinner[] = winners
      .map((x, i) => ({ wallet: x.holder.wallet, place: i + 1, sol: split.winners[i], tokens: 0, drawdownPct: x.verdict.drawdownPct ?? 0 }))
      .filter(w => !unchecked.has(w.wallet))
    // What the rules ask a pot to hold, and never less than is worth sending.
    const minPot = Math.max(d.config.minPayoutSol, d.rules.minPotSol)
    const nobody = due.length === 0 || tooSmall(pot, due.map(w => w.sol), minPot)
    const paid = nobody || locked ? [] : due

    // Published before anything is sent, so the payout can carry its fingerprint.
    const text = JSON.stringify(
      buildReceipt({
        token: d.mint,
        round: r,
        endsAt,
        rules: d.rules,
        pot,
        minPot,
        price,
        points,
        ranked,
        dropped,
        winners: paid,
        split: nobody || locked ? splitPot(pot, 0) : split,
        paused: locked && !nobody,
        practice: !paying || !!d.config.practiceRun,
      }),
    )
    const receipt = await fingerprint(text)
    await store.saveReceipt(r, receipt, text)

    if (!paying) {
      return finish(
        'paused',
        { potBefore: pot, price, split: splitPot(pot, 0), practice: { winners: paid, split: nobody ? splitPot(pot, 0) : split }, receipt },
        `practice: would have paid ${paid.length} winner(s), nothing sent`,
      )
    }
    if (winners.length > 0 && due.length === 0) {
      const error = 'The leaders could not be checked in time: too many transactions, or a slow or failing RPC.'
      return finish('failed', { error, potBefore: pot, price, split: splitPot(pot, 0), receipt }, `${error} Pot carried over`)
    }
    if (nobody) {
      const small = winners.length > 0 ? { inLine: ranked.filter(x => x.verdict.eligible).length, min: minPot } : null
      return finish('rollover', { potBefore: pot, price, split: splitPot(pot, 0), receipt, ...(small ? { small } : {}) }, `${small ? 'pot too small to pay out' : 'nobody qualified'}, pot carried over`)
    }

    if (locked) {
      const inLine = ranked.filter(x => x.verdict.eligible).length
      return finish('paused', { potBefore: pot, price, split: splitPot(pot, 0), receipt, locked: { inLine } }, `payouts are paused until a new high, ${inLine} in line, pot carried over`)
    }

    const transfers = paid.map(w => ({ to: w.wallet, lamports: lamports(w.sol) }))
    const platform = d.config.platformWallet
    if (platform && split.platform > 0) {
      // A program's own address is a valid one, but the chain refuses a payout that sends it SOL.
      if ((await chain!.cannotReceive([platform])).has(platform)) notes.push(`round ${r}: PLATFORM_WALLET can't be sent SOL, so its share stays in the payout wallet`)
      else transfers.push({ to: platform, lamports: lamports(split.platform) })
    }

    const signed = await chain!.buildPayout(transfers, receiptMemo(r, receipt))
    const tx: PendingTx = { ...signed, sentAt: now }
    const patch: Partial<RoundDoc> = { status: 'sending', tx, potBefore: pot, price, split, winners: paid, receipt }
    if (!(await store.updateRound(r, patch, { status: ['settling'], lockId }))) return 'busy'
    notes.push(`round ${r}: sending ${tx.sig} to ${paid.length} winner(s)`)
    const sent = (await store.round(r))!
    return afterSend(d, sent, await chain!.send(tx, SEND_WAIT_MS), now, notes)
  } catch (err) {
    const message = errorText(err)
    notes.push(`round ${r}: ${message}`)
    if (now - endsAt > GIVE_UP_MS) {
      const pot = (await store.meta(meta.start)).potSol
      return finish(paying ? 'failed' : 'paused', { error: message, potBefore: pot, split: splitPot(pot, 0) }, 'gave up, pot carried over')
    }
    // Let the next trigger retry straight away. Nothing was signed, so this isn't an attempt: a flaky RPC, which
    // somebody else may be causing, gets the full ten minutes.
    await store.updateRound(r, { lockedAt: 0, attempts: attempts - 1, error: message }, { status: ['settling'], lockId })
    return 'retry'
  }
}

/** A platform share too small to send stays in the pot. */
function splitFor(config: SettleConfig, s: PotSplit): PotSplit {
  if (!config.platformWallet || s.platform >= RENT_EXEMPT_SOL) return s
  return { ...s, platform: 0, payout: s.payout - s.platform, carry: s.carry + s.platform }
}

/**
 * Takes the front of the line, checking each wallet on chain, until every place
 * is filled by a wallet that passed or nobody is left. When a check changes the
 * ledger, the line is worked out again. Without a chain (nothing is paid) it
 * takes the line as it is.
 *
 * What a wallet holds is read once, after 0:00, and kept on the round, so what
 * has to be checked is fixed: later transactions can't add to it.
 *
 * Anyone can bury a wallet's account in specks. That must never move somebody
 * else up the line, so a wallet still being checked holds the round back (this
 * throws, and the next try goes on from there), and one that can't be checked
 * in time keeps its place: its share stays in the pot.
 */
async function verifiedWinners(
  d: SettleDeps,
  judge: (holders: readonly StoredHolder[]) => Ranked[],
  holders: readonly StoredHolder[],
  round: { r: number; endsAt: number; lockId: string; held: Record<string, Held>; minSlot: number },
  now: number,
  notes: string[],
): Promise<{ ranked: Ranked[]; winners: Ranked[]; dropped: { wallet: string; why: DropReason }[] }> {
  const places = d.rules.shares.length
  const { chain, rpc, store } = d
  const { r, endsAt } = round
  let held = round.held
  const passed = new Set<string>()
  const dropped = new Map<string, DropReason>()
  let ranked = judge(holders)
  const line = () => ranked.filter(x => x.verdict.eligible && dropped.get(x.holder.wallet) !== 'blocked')
  if (!chain) return { ranked, winners: line().slice(0, places), dropped: [] }
  if (!rpc) throw new Error('there is no RPC to check the leaders with')

  let stopAt = 0
  let budget = AUDIT_FETCH
  for (;;) {
    const settled = (x: Ranked) => passed.has(x.holder.wallet) || dropped.has(x.holder.wallet)
    const front = line()
    const winners = front.slice(0, places)
    if (winners.every(settled)) {
      // Wallets further back were checked too, but no place depended on them.
      const last = winners.length < places ? Infinity : ranked.indexOf(winners[places - 1])
      const mattered = new Set(ranked.filter((_, i) => i <= last).map(x => x.holder.wallet))
      return { ranked, winners, dropped: [...dropped].filter(([w]) => mattered.has(w)).map(([wallet, why]) => ({ wallet, why })) }
    }

    const batch = front.filter(x => !settled(x)).slice(0, VERIFY_BATCH).map(x => x.holder as StoredHolder)
    const wallets = batch.map(h => h.wallet)
    const unread = wallets.filter(w => !held[w])
    const [read, blocked] = await Promise.all([
      unread.length ? chain.tokenBalances(unread, Math.max(round.minSlot, ...batch.map(h => h.slot))) : new Map<string, Held>(),
      chain.cannotReceive(wallets),
    ])
    // Counted from here: a balance that takes long to answer must not use up the time for checking the others.
    stopAt ||= Date.now() + AUDIT_MS
    // One that couldn't be read waits for the next try. So does one read before the wallet's last trade: the two can't be compared.
    const fresh = batch.flatMap(h => {
      const got = held[h.wallet] ? undefined : read.get(h.wallet)
      return got && got.slot >= Math.max(round.minSlot, h.slot) ? [[h.wallet, got] as const] : []
    })
    if (fresh.length > 0) {
      held = { ...held, ...Object.fromEntries(fresh) }
      if (!(await store.updateRound(r, { held }, { status: ['settling'], lockId: round.lockId }))) throw new Error('another instance took this round over')
    }

    const audit = await auditAccounts(store, rpc, d.mint, wallets.filter(w => held[w]).map(wallet => ({ wallet, ...held[wallet] })), { now, roundMinutes: d.rules.roundMinutes, maxFetch: budget, stopAt })
    budget -= audit.fetched
    if (audit.events > 0) notes.push(`round ${r}: found ${audit.events} token move(s) the coin's own list doesn't show`)
    for (const w of audit.short) notes.push(`round ${r}: ${w} holds ${held[w].amount}, less than its trades say: marked as moved out`)
    if (audit.events > 0 || audit.short.size > 0) ranked = judge(await store.holders())

    const eligible = new Set(line().map(x => x.holder.wallet))
    const waiting: string[] = []
    // The check itself may have ruled some of them out.
    for (const w of wallets.filter(x => eligible.has(x))) {
      if (blocked.has(w)) {
        dropped.set(w, 'blocked')
        notes.push(`round ${r}: ${w} can't be sent SOL: skipped`)
      } else if (audit.complete.has(w)) passed.add(w)
      else if (now - endsAt > (audit.stuck.has(w) ? STUCK_WAIT_MS : AUDIT_WAIT_MS)) {
        dropped.set(w, 'unchecked')
        notes.push(`round ${r}: ${w} could not be fully checked in time: its share stays in the pot`)
      } else waiting.push(w)
    }
    // Only a wallet about to be paid is worth waiting for.
    const next = new Set(line().slice(0, places).map(x => x.holder.wallet))
    const first = waiting.filter(w => next.has(w))
    if (first.length > 0) throw new Error(`still checking ${first.length} of the leaders' accounts`)
  }
}

async function afterSend(d: SettleDeps, doc: RoundDoc, state: TxState, now: number, notes: string[]): Promise<Outcome> {
  const { store } = d
  const r = doc.round
  // Only while the round still holds this very transaction: another instance may have replaced it since.
  const guard = { status: ['sending'] as const, txSig: doc.tx!.sig }
  switch (state) {
    case 'confirmed': {
      // Debit the pot exactly once, then mark the round paid. The burn share was never sent: it is set aside in the wallet.
      const winnersSol = doc.winners.reduce((s, w) => s + w.sol, 0)
      await store.applyMeta(
        { accountedBelow: r },
        { potSol: -(winnersSol + doc.split.burn + doc.split.platform), burnOwedSol: doc.split.burn, paidOutSol: winnersSol },
        { lastAccountedRound: r },
      )
      await store.recordWins(doc.winners.map(w => ({ wallet: w.wallet, sol: w.sol })), r)
      await store.updateRound(r, { status: 'paid', at: d.now?.() ?? Date.now(), error: null }, guard)
      await markSettled(store, r)
      notes.push(`round ${r}: paid, ${doc.tx?.sig}`)
      return 'done'
    }
    case 'failed':
    case 'expired': {
      // Either way it paid nobody and never can, so a fresh one is safe, a few times.
      const why = state === 'failed' ? 'was refused by the chain' : 'did not land in time'
      if (doc.attempts >= MAX_ATTEMPTS || now - doc.endsAt > GIVE_UP_MS) {
        if (!(await store.updateRound(r, { status: 'failed', at: now, error: `The payout ${why}. The pot carries over.` }, guard))) return 'busy'
        await markSettled(store, r)
        notes.push(`round ${r}: payout ${why}, gave up, pot carried over`)
        return 'done'
      }
      if (!(await store.updateRound(r, { status: 'settling', tx: null, winners: [], lockedAt: 0, error: `payout ${why}` }, guard))) return 'busy'
      notes.push(`round ${r}: payout ${why}, will rebuild`)
      return 'retry'
    }
    case 'pending':
      notes.push(`round ${r}: payout still confirming`)
      return 'retry'
  }
}

function markSettled(store: LiveStore, r: number) {
  return store.applyMeta({ settledBelow: r }, {}, { lastSettledRound: r })
}

/**
 * Resolves a claim left from an earlier run, then claims what has accrued
 * since. Never throws: what went wrong is kept in meta.claimError, which the
 * health check reports.
 */
async function claimFees({ store, rules }: SettleDeps, chain: Chain, start: number, now: number, notes: string[]): Promise<void> {
  const m = await store.meta(start)
  let fault: string | null = null
  try {
    if (m.claim && !(await resolveClaim(store, chain, rules, start, m.claim, notes))) {
      notes.push(`claim ${m.claim.sig} is not settled yet`)
      return
    }
    const built = await chain.buildClaim()
    if (built) {
      const { fault: unclaimed, ...signed } = built
      const tx: PendingTx = { ...signed, sentAt: now }
      // Not one that was counted before: it would confirm, and count, once more.
      if (!(await store.applyMeta({ noClaim: true, notClaimed: tx.sig }, {}, { claim: tx }))) return
      await resolveClaim(store, chain, rules, start, tx, notes)
      if (unclaimed) {
        fault = unclaimed
        notes.push(fault)
      }
    }
  } catch (err) {
    fault = errorText(err)
    notes.push(`fee claim skipped: ${fault}`)
  }
  if (fault !== (m.claimError ?? null)) await store.setMeta({ claimError: fault })
}

/**
 * Between rounds: finishes a fee claim an earlier run left unsettled, or claims
 * what has come in since once that is worth it, so the payout wallet really
 * holds the pot the site shows. A round that ended makes its own claim.
 */
export async function finishClaim(d: SettleDeps): Promise<string[]> {
  const notes: string[] = []
  const now = d.now?.() ?? Date.now()
  const start = firstRoundStart(now, d.rules.roundMinutes)
  const m = await d.store.meta(start)
  if (!d.chain) return notes
  if (m.claim) await resolveClaim(d.store, d.chain, d.rules, start, m.claim, notes)
  else if (d.config.payoutsEnabled && m.pendingFeesSol >= CLAIM_BETWEEN_SOL) {
    const clock = clockNow(d.rules, m, now)
    const due = lastEndedRound(now, clock.start, clock.rules.roundMinutes)
    const left = roundEnd(due + 1, clock.start, clock.rules.roundMinutes) - now
    if (m.lastSettledRound >= due && left > CLAIM_QUIET_MS) await claimFees(d, d.chain, start, now, notes)
  }
  return notes
}

/** True once the claim is settled either way. False while its outcome, or the SOL it brought, can't be read yet. */
async function resolveClaim(store: LiveStore, chain: Chain, rules: Rules, start: number, tx: PendingTx, notes: string[]): Promise<boolean> {
  const state = await chain.send(tx, 20_000)
  if (state === 'pending') return false
  if (state === 'confirmed') {
    const sol = await chain.solReceived(tx.sig)
    // Counting it as zero would drop these fees from the pot for good.
    if (sol == null) return false
    // Nobody else adds to this list while the claim is the pending one.
    const { claimedSigs } = await store.meta(start)
    const counted = [tx.sig, ...(claimedSigs ?? [])].slice(0, CLAIMS_REMEMBERED)
    // The burn share is set aside in the same step that counts the claim, so neither can happen without the other.
    const credit = creditOf(sol, rules)
    // What was waiting is in the pot now. Read again a little later, or a node that lags would show it twice.
    if (await store.applyMeta({ claimSig: tx.sig }, credit, { claim: null, claimedSigs: counted, pendingFeesSol: 0, smallFeesSol: 0, pendingFeesAt: Date.now() })) notes.push(`claimed ${sol} SOL of creator fees, ${credit.burnOwedSol} of it set aside to burn`)
  } else {
    await store.applyMeta({ claimSig: tx.sig }, {}, { claim: null })
  }
  return true
}

/**
 * Buys the token back with the SOL set aside for burning, then burns what was
 * bought. It waits until `minBurnSol` has built up, so the swap and network fees
 * stay a sliver of what is burned; until then, and while burning is paused, the
 * SOL stays set aside and is never paid out as part of the pot. Each step is stored before it is sent and measured from its own
 * confirmed transaction. A failed step leaves the SOL (or tokens) owed, and
 * the next run tries again.
 */
export async function runBurn(d: SettleDeps): Promise<string[]> {
  const notes: string[] = []
  const chain = d.chain
  if (!chain || !d.config.payoutsEnabled) return notes
  const now = d.now?.() ?? Date.now()
  const start = firstRoundStart(now, d.rules.roundMinutes)
  let m = await d.store.meta(start)

  if (m.burn) {
    if (!(await resolveBurn(d.store, chain, m.burn, m.bought ?? null, now, notes))) return notes
    m = await d.store.meta(start)
  }
  if (!d.config.burnEnabled) return notes

  let next: LiveMeta['burn'] = null
  if (m.unburnedTokens > 1e-6) {
    next = { ...(await chain.buildBurn(m.unburnedTokens)), sentAt: now, stage: 'burn', sol: 0, tokens: m.unburnedTokens }
  } else if (m.burnOwedSol >= d.config.minBurnSol) {
    const spend = Math.min(m.burnOwedSol, d.config.maxBuySol ?? Infinity)
    // A fifth of what the price says leaves room for a market so thin that the buyback moves it, not for a swap that gives the SOL away.
    // The averaged price: the last trade alone could be a speck at any price.
    const price = d.burnPrice ? await d.burnPrice() : (await closeOf(d.store, d.rules, now, m.lastPrice)).price
    const minTokens = price > 0 ? (spend / price) * 0.2 : 0
    next = { ...(await chain.buildBuyback(lamports(spend), minTokens)), sentAt: now, stage: 'buy', sol: spend, tokens: 0 }
  }
  if (!next) return notes
  // Building it takes a while. A run that overlapped this one may have finished a whole buyback since the balance
  // was read, so what this one spends must still be there, not only the slot free.
  const unspent = next.stage === 'buy' ? { burnOwedAtLeast: next.sol } : { unburnedAtLeast: next.tokens }
  if (!(await d.store.applyMeta({ noBurn: true, ...unspent }, {}, { burn: next }))) return notes
  await resolveBurn(d.store, chain, next, m.bought ?? null, now, notes)
  return notes
}

async function resolveBurn(store: LiveStore, chain: Chain, tx: NonNullable<LiveMeta['burn']>, bought: BurnDoc['buy'], now: number, notes: string[]): Promise<boolean> {
  const state = await chain.send(tx, 25_000)
  if (state === 'pending') return false
  if (state !== 'confirmed') {
    await store.applyMeta({ burnSig: tx.sig }, {}, { burn: null })
    notes.push(`${tx.stage} ${tx.sig} did not land; will retry`)
    return true
  }
  if (tx.stage === 'buy') {
    const tokens = await chain.tokensReceived(tx.sig)
    // Counting it as zero would leave what was bought unburned for good.
    if (tokens == null) return false
    await store.applyMeta({ burnSig: tx.sig }, { burnOwedSol: -tx.sol, burnSpentSol: tx.sol, unburnedTokens: tokens }, { burn: null, bought: { sig: tx.sig, sol: tx.sol } })
    notes.push(`bought back ${tokens} tokens for ${tx.sol} SOL`)
  } else {
    // Noted first: if this run dies in between, the next one finds the burn still pending and notes the same one again.
    await store.saveBurn({ sig: tx.sig, buy: bought, tokens: tx.tokens, at: now })
    await store.applyMeta({ burnSig: tx.sig }, { unburnedTokens: -tx.tokens, burnedTokens: tx.tokens }, { burn: null, bought: null })
    notes.push(`burned ${tx.tokens} tokens`)
  }
  return true
}
