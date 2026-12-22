import { createHmac } from 'node:crypto'
import { ed25519 } from '@noble/curves/ed25519.js'
import bs58 from 'bs58'
import { ballotOf, COUNT_EVERY_MS, leading, MAX_WEIGHT_SHARE, potName, QUORUM, reached, rulesWith, samePayout, SIGNED_FOR_MS, tally, voteMessage, type Ballot, type Quorum, type Tally } from '@/engine/ballot'
import type { Rules } from '@/engine/rules'
import { firstRoundStart, roundAt, roundEnd, roundMs } from './clock'
import type { StoredHolder } from './fold'
import { isWallet } from './parse'
import type { Reader } from './practice'
import type { BalanceCheck, LiveMeta, LiveStore } from './store'

/**
 * The always-open vote (engine/ballot.ts), and how its result reaches the pot.
 *
 * Votes are counted once an hour. A result that differs from what is in place
 * is announced for the next round and takes over at that round's start. From
 * the announcement on, the change is a fixed schedule that every reader works
 * out the same way, however late the rounds before it are settled. It is
 * stored as in place once they all are, so a round is always ranked, split and
 * timed by the rules it ran under. Everything about it lives in the meta
 * document, changed in single guarded steps.
 *
 * On $WICK only its holders decide, by a signed message, one vote a token.
 * Visitors' votes are counted apart and change nothing. In a practice run
 * there are no holders of ours, and the pot is pretend, so visitors decide.
 */

const LOG = 10
/** A result is announced at least this long before the first round it is for. */
const NOTICE_MS = 60_000
/** Most voters that count, the heaviest first: each one's balance is kept an eye on. */
const MOST_VOTERS = 1_000
/** Each voter's balance is read from the chain once in every stretch this long, at a minute nobody outside can know. */
export const CHECK_EVERY_MS = 15 * 60_000
/** A wallet's first vote counts once it is this old, so at least one whole stretch lies in between. */
export const WATCHED_MS = 2 * CHECK_EVERY_MS
const READ_AT_ONCE = 25
const READ_PER_TICK = 200

type Voted = Pick<LiveMeta, 'start' | 'voted' | 'voteNext'>

/** The rules the rounds being settled run under: the listing's, with what the votes have changed. */
export const rulesNow = (listing: Rules, meta: Pick<LiveMeta, 'voted'>): Rules => rulesWith(listing, meta.voted)

/** What rounds are timed and paid by, from `at` on. */
export interface Clock {
  rules: Rules
  start: number
}
export interface Change extends Clock {
  /** The first round it is for, and when that begins. */
  round: number
  at: number
  ballot: Ballot
}

/**
 * An announced result, as the schedule it starts. `start` renumbers the rounds
 * for its length: the round before keeps its end and the new one its number,
 * so nothing before or after it moves.
 */
export function changeOf(listing: Rules, meta: Voted): Change | null {
  if (!meta.voteNext) return null
  const { ballot, fromRound: round } = meta.voteNext
  const at = roundEnd(round - 1, meta.start, rulesNow(listing, meta).roundMinutes)
  return { round, at, ballot, rules: rulesWith(listing, ballot), start: at - (round - 1) * roundMs(ballot.roundMinutes) }
}

/** What the round under way at `now` runs under, whether or not the rounds before it are settled. */
export function clockNow(listing: Rules, meta: Voted, now: number): Clock {
  const change = changeOf(listing, meta)
  return change && now >= change.at ? { rules: change.rules, start: change.start } : { rules: rulesNow(listing, meta), start: meta.start }
}

const metaOf = (store: LiveStore, listing: Rules, now: number) => store.meta(firstRoundStart(now, listing.roundMinutes), listing.roundMinutes)
const words = (b: Ballot) => `${b.winners} winner(s), ${b.split}, ${b.roundMinutes} min, pot ${potName(b.minPot)}`

/** Puts an announced result in place, once its round has begun and every round before it is settled. */
export async function applyVote(store: LiveStore, listing: Rules, now = Date.now()): Promise<string[]> {
  const meta = await metaOf(store, listing, now)
  const change = changeOf(listing, meta)
  if (!change || now < change.at || meta.lastSettledRound !== change.round - 1) return []
  const from = ballotOf(rulesNow(listing, meta))
  const { round, start, ballot, at } = change
  const applied = await store.applyMeta(
    { settledBelow: round, voteNextAt: meta.voteNext!.decidedAt },
    {},
    { start, began: meta.began ?? meta.start, roundMinutes: ballot.roundMinutes, voted: ballot, voteNext: null, voteLog: [{ at, round, from, to: ballot }, ...(meta.voteLog ?? [])].slice(0, LOG) },
  )
  return applied ? [`vote: round ${round} on runs with ${words(ballot)}`] : []
}

/** The hour's count, once. `count` is only asked for when it is due. */
export async function countVotes(store: LiveStore, listing: Rules, count: () => Promise<Standings>, now = Date.now()): Promise<string[]> {
  const hour = Math.floor(now / COUNT_EVERY_MS) * COUNT_EVERY_MS
  const meta = await metaOf(store, listing, now)
  if ((meta.voteCountedAt ?? 0) >= hour || meta.voteNext) return []
  const rules = rulesNow(listing, meta)
  const current = ballotOf(rules)
  if (!current) return []
  const asked = Date.now()
  const { deciding, quorum } = await count()
  // Counting takes a moment, and the round it announces must not have begun by the time it is stored.
  const soon = now + (Date.now() - asked) + NOTICE_MS
  const to = reached(deciding, quorum) ? leading(deciding, current) : current
  const voteNext = samePayout(to, current) ? null : { ballot: to, fromRound: roundAt(soon, meta.start, rules.roundMinutes) + 1, decidedAt: now }
  if (!(await store.applyMeta({ voteCountedBefore: hour }, {}, { voteCountedAt: hour, voteNext }))) return []
  return voteNext ? [`vote: ${words(to)} from round ${voteNext.fromRound}`] : []
}

export interface Standings {
  /** The votes that change the pot, and what they need to. */
  deciding: Tally
  quorum: Quorum
  /** Visitors' votes, where they don't decide. */
  crowd: Tally | null
}

/**
 * The tokens a wallet bought and still has. What it sold or sent comes off
 * what it bought, not off what it was sent: buying once and selling must not
 * leave room to borrow somebody's bag for a vote.
 */
export function ownTokens(h: StoredHolder): number {
  const gone = h.gone ?? (h.sold || h.movedOut ? Number.POSITIVE_INFINITY : 0)
  return Math.max(0, Math.min(h.balance, h.bought - gone))
}

/**
 * What a wallet's vote weighs by the ledger: the tokens it bought and has held
 * for the hold time, up to the most one wallet may weigh. Nothing below the
 * smallest bag that can be paid. Read when votes are counted, so selling takes
 * the weight along.
 */
export function weightOf(h: StoredHolder | undefined, rules: Rules, supply: number, now: number): number {
  if (!h || !isWallet(h.wallet)) return 0
  const fresh = (h.recent ?? []).reduce((s, l) => (l.at + rules.minHoldMinutes * 60_000 > now ? s + l.tokens : s), 0)
  const held = ownTokens(h) - fresh
  return held < rules.minBalance ? 0 : Math.min(held, supply * MAX_WEIGHT_SHARE)
}

/**
 * Reads the balance of each voter whose turn it is. The ledger can't see a
 * plain transfer out, so tokens passed from wallet to wallet would vote in
 * each; and reading them at the count alone would only take borrowing a bag
 * for that minute. One that can't be read is tried again the next minute and
 * holds nobody up. Stops at `by`: whoever is left has the rest of the stretch.
 */
export async function checkVoters(store: LiveStore, chain: Pick<Reader, 'tokenBalances'>, voters: readonly Voter[], o: { now: number; by: number; secret: string }): Promise<number> {
  const stretch = Math.floor(o.now / CHECK_EVERY_MS)
  const minute = Math.floor((o.now % CHECK_EVERY_MS) / 60_000)
  // The last minute is left over for those that couldn't be read in theirs.
  const turn = (wallet: string) => parseInt(createHmac('sha256', o.secret).update(`check:${stretch}:${wallet}`).digest('hex').slice(0, 8), 16) % 14
  const due = voters.filter(v => (v.checks?.[0]?.at ?? 0) < stretch * CHECK_EVERY_MS && minute >= turn(v.wallet)).slice(0, READ_PER_TICK)
  let read = 0
  for (let i = 0; i < due.length && Date.now() < o.by; i += READ_AT_ONCE) {
    const some = due.slice(i, i + READ_AT_ONCE)
    const held = await chain.tokenBalances(some.map(v => v.wallet), some.reduce((s, v) => Math.max(s, v.slot), 0))
    await store.addChecks(new Map([...held].map(([wallet, h]) => [wallet, h.amount])), o.now)
    read += held.size
  }
  return read
}

/** A vote that weighs something by the ledger. */
export interface Voter {
  wallet: string
  ballot: Ballot
  weight: number
  slot: number
  since: number
  checks?: BalanceCheck[]
}

interface VoteInput {
  rules: Rules
  practice: boolean
  supply: number
  now: number
  exclude: ReadonlySet<string>
  /** Asked for only where holders decide. */
  holders: () => Promise<readonly StoredHolder[]>
}

/** The holders whose votes weigh something, heaviest first. */
export async function votersNow(store: LiveStore, o: VoteInput): Promise<Voter[]> {
  const votes = o.practice ? [] : (await store.holderVotes()).filter(v => !o.exclude.has(v.key))
  if (votes.length === 0) return []
  const byWallet = new Map((await o.holders()).map(h => [h.wallet, h]))
  return votes
    .map(({ key, ballot, at, since = at, checks }) => ({ wallet: key, ballot, since, checks, slot: byWallet.get(key)?.slot ?? 0, weight: weightOf(byWallet.get(key), o.rules, o.supply, o.now) }))
    .filter(v => v.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MOST_VOTERS)
}

/**
 * Where the vote stands. A holder's vote weighs the least that the ledger and
 * every check of the last hour say its wallet had.
 */
export async function standings(store: LiveStore, o: VoteInput): Promise<Standings> {
  const visitors = tally((await store.crowdVotes()).map(v => ({ ballot: v.ballot, weight: v.count, voters: v.count })))
  if (o.practice) return { deciding: visitors, quorum: { voters: 1, weight: 1 }, crowd: null }
  const watched = (await votersNow(store, o)).filter(v => v.since <= o.now - WATCHED_MS)
  const seen = watched.filter(v => (v.checks?.[0]?.at ?? 0) > o.now - WATCHED_MS)
  const least = (v: Voter) => Math.min(v.weight, ...v.checks!.filter(c => c.at > o.now - COUNT_EVERY_MS - CHECK_EVERY_MS).map(c => c.held))
  const deciding = tally(seen.map(v => ({ ballot: v.ballot, weight: least(v) })))
  // If the chain can't be read for most of them, the few that are left don't decide.
  const unread = watched.reduce((s, v) => s + v.weight, 0) - seen.reduce((s, v) => s + v.weight, 0)
  return { deciding, quorum: { voters: QUORUM.wallets, weight: Math.max(o.supply * QUORUM.supplyShare, unread) }, crowd: visitors }
}

/**
 * True if `wallet` signed exactly this vote, a moment ago. Strict on purpose:
 * eight addresses, the all-zero one among them, have no key at all, and Node's
 * own check takes made-up signatures for them (`zip215: false` turns those away).
 */
export function signedBy(v: { ballot: Ballot; wallet: string; at: number; signature: string; mint: string; ticker: string }, now = Date.now()): boolean {
  if (!Number.isSafeInteger(v.at) || v.at > now + 60_000 || v.at < now - SIGNED_FOR_MS) return false
  try {
    const signature = bs58.decode(v.signature)
    const wallet = bs58.decode(v.wallet)
    if (signature.length !== 64 || wallet.length !== 32) return false
    return ed25519.verify(signature, new TextEncoder().encode(voteMessage(v)), wallet, { zip215: false })
  } catch {
    return false
  }
}

/**
 * An internet address, scrambled so the stored one can't be turned back into
 * it without the server's secret. IPv6 homes get a whole block of addresses,
 * so only the block counts.
 */
export function scramble(ip: string, secret: string): string {
  // An IPv4 address can come written as an IPv6 one.
  const plain = ip.includes('.') ? ip.slice(ip.lastIndexOf(':') + 1) : ip
  const block = plain.includes(':') ? expand(plain).slice(0, 4).join(':') : plain
  return createHmac('sha256', secret).update(`vote:${block}`).digest('hex').slice(0, 32)
}

function expand(ip: string): string[] {
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length)
  return [...left, ...Array<string>(zeros).fill('0'), ...right].map(x => x.replace(/^0+(?=.)/, ''))
}
