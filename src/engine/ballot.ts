import { SETTING_OPTIONS, sharesFor, type ListingSettings } from './listing'
import type { Rules } from './rules'

/**
 * The always-open vote on how $WICK's pot pays. What can be voted on is a
 * fixed menu, the same one listings pick from, and every option on it is safe:
 * the rules that stop manipulation (hold time, minimum bag, counted buys, the
 * closing average, the loss cap) and the burn are never on the ballot.
 * Rounds and votes from before the pot's size was asked for don't have it.
 */
export type Ballot = Pick<ListingSettings, 'winners' | 'split' | 'roundMinutes' | 'minPot'>
export type Question = keyof Ballot
export const QUESTIONS = ['winners', 'split', 'roundMinutes', 'minPot'] as const satisfies readonly Question[]

/** Votes are counted this often, on the hour. */
export const COUNT_EVERY_MS = 60 * 60_000
/** One token, one vote, up to this share of the supply in one wallet. */
export const MAX_WEIGHT_SHARE = 0.01
/** A count changes something only if at least this many wallets voted, with at least this share of the supply between them. */
export const QUORUM = { wallets: 5, supplyShare: 0.01 }
/** A signed vote is accepted this long after it was signed. */
export const SIGNED_FOR_MS = 5 * 60_000

/** Reads a ballot from untrusted JSON. Null unless every answer is on the menu and nothing else is there. */
export function parseBallot(input: unknown): Ballot | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null
  const given = input as Record<string, unknown>
  if (Object.keys(given).length !== QUESTIONS.length) return null
  for (const q of QUESTIONS) if (!(SETTING_OPTIONS[q] as readonly unknown[]).includes(given[q])) return null
  return { winners: given.winners, split: given.split, roundMinutes: given.roundMinutes, minPot: given.minPot } as Ballot
}

export const sameBallot = (a: Ballot, b: Ballot) => QUESTIONS.every(q => a[q] === b[q])
/** True if both pay the same way. With one winner there is nothing to split, so how doesn't matter. */
export const samePayout = (a: Ballot, b: Ballot) => sameBallot(a, a.winners === 1 && b.winners === 1 ? { ...b, split: a.split } : b)

/** Those rules with a vote's answers in place of the listing's. */
export function rulesWith(rules: Rules, ballot: Ballot | null | undefined): Rules {
  return ballot ? { ...rules, shares: sharesFor(ballot.winners, ballot.split), roundMinutes: ballot.roundMinutes, minPotSol: ballot.minPot ?? rules.minPotSol } : rules
}

/** The ballot that would give those rules. Null for rules that aren't on the menu. */
export function ballotOf(rules: Pick<Rules, 'shares' | 'roundMinutes' | 'minPotSol'>): Ballot | null {
  const winners = SETTING_OPTIONS.winners.find(n => n === rules.shares.length)
  const roundMinutes = SETTING_OPTIONS.roundMinutes.find(n => n === rules.roundMinutes)
  const minPot = SETTING_OPTIONS.minPot.find(n => n === rules.minPotSol)
  if (winners === undefined || roundMinutes === undefined || minPot === undefined) return null
  const split = SETTING_OPTIONS.split.find(s => sharesFor(winners, s).every((x, i) => Math.abs(x - rules.shares[i]) < 1e-9))
  return split === undefined ? null : { winners, split, roundMinutes, minPot }
}

/** How much each answer got. */
export interface Tally {
  /** How many voted. */
  voters: number
  /** What they weigh together. */
  weight: number
  answers: { [Q in Question]: Partial<Record<Ballot[Q], number>> }
}

/** `voters` counts a row as that many people, for votes that were already added up. */
export function tally(votes: Iterable<{ ballot: Ballot; weight: number; voters?: number }>): Tally {
  const t: Tally = { voters: 0, weight: 0, answers: { winners: {}, split: {}, roundMinutes: {}, minPot: {} } }
  for (const { ballot, weight, voters = 1 } of votes) {
    if (!(weight > 0)) continue
    t.voters += voters
    t.weight += weight
    for (const q of QUESTIONS) {
      // A vote from before the question was asked says nothing about it.
      if (ballot[q] === undefined) continue
      const row = t.answers[q] as Record<string, number>
      row[ballot[q]] = (row[ballot[q]] ?? 0) + weight
    }
  }
  return t
}

/** The answer with the most behind it to each question. A tie changes nothing if what is in place is part of it. */
export function leading(t: Tally, current: Ballot): Ballot {
  const pick = <Q extends Question>(q: Q): Ballot[Q] => {
    const row = t.answers[q] as Record<string, number>
    const got = (o: Ballot[Q]) => row[String(o)] ?? 0
    const most = Math.max(0, ...Object.values(row))
    if (got(current[q]) === most) return current[q]
    return (SETTING_OPTIONS[q] as unknown as readonly Ballot[Q][]).find(o => got(o) === most) ?? current[q]
  }
  return { winners: pick('winners'), split: pick('split'), roundMinutes: pick('roundMinutes'), minPot: pick('minPot') }
}

export interface Quorum {
  voters: number
  weight: number
}
export const reached = (t: Tally, q: Quorum) => t.voters >= q.voters && t.weight >= q.weight

export const SPLIT_NAMES: Record<Ballot['split'], string> = { top: 'top-heavy', balanced: 'balanced', even: 'even' }

/** "0.25 SOL", or "any size". */
export const potName = (minPot: number) => (minPot > 0 ? `${minPot} SOL` : 'any size')

/** What a wallet signs. The server writes the same text from the vote it was sent, so nothing but this exact vote can pass. */
export function voteMessage(v: { ballot: Ballot; wallet: string; at: number; mint: string; ticker: string }): string {
  return [
    `Wicked: my vote on how $${v.ticker} pays`,
    '',
    `Winners each round: ${v.ballot.winners}`,
    `Split between them: ${SPLIT_NAMES[v.ballot.split]}`,
    `Round length: ${v.ballot.roundMinutes} minutes`,
    `Smallest pot that pays: ${potName(v.ballot.minPot)}`,
    '',
    'This proves the wallet is yours. It is not a transaction, it is free, and it cannot move your funds.',
    '',
    `Wallet: ${v.wallet}`,
    `Coin: ${v.mint}`,
    `Signed: ${new Date(v.at).toISOString()}`,
  ].join('\n')
}
