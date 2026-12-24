import { lastPaidOf, settledRounds, type MarketView } from '@/data/view'

type Pot = Pick<MarketView, 'pot' | 'minPot' | 'rules' | 'results' | 'lastPaid'>

export interface PotFill {
  /** SOL the pot must hold before it pays. */
  needs: number
  /** How much of that it holds, 0 to 1. */
  share: number
  full: boolean
  /** Rounds in a row that paid nobody, up to the one under way. */
  rolled: number
  /** There may have been more: every round we know of rolled over. */
  orMore: boolean
}

/** How far the pot is from paying. Null where a pot of any size pays. */
export function potFill(m: Pot): PotFill | null {
  if (!(m.rules.minPotSol > 0)) return null
  const needs = Math.max(m.minPot ?? 0, m.rules.minPotSol)
  const paid = lastPaidOf(m)
  // Nobody was ever paid, so every round so far rolled over. Without word on that, only the rounds here are sure.
  const known = paid != null || m.lastPaid === null || (m.results.at(-1)?.round ?? 1) === 1
  const rolled = known ? settledRounds(m) - (paid?.round ?? 0) : m.results.length
  return { needs, share: Math.min(1, Math.max(0, m.pot / needs)), full: m.pot >= needs, rolled, orMore: !known }
}

const HOUR = 3_600_000
/** Rounds looked back over, at most. */
const PACE_ROUNDS = 12

/**
 * When the pot is full if fees keep coming like they just did, in words: "about
 * 2 hours", going by "the last 3 hours". Null when that would be a guess: less
 * than an hour to go by, a pot that isn't filling, or more than a day to go.
 */
export function potPace(m: Pot & Pick<MarketView, 'now'>): { left: string; over: string } | null {
  const f = potFill(m)
  if (!f || f.full) return null
  // Only since the last payout: that one took most of the pot.
  const paid = lastPaidOf(m)?.round ?? 0
  const first = m.results.slice(0, PACE_ROUNDS).findLast(r => r.round > paid)
  if (!first) return null
  const took = m.now - first.at
  const grew = m.pot - first.potBefore
  if (took < HOUR || grew <= 0) return null
  const left = ((f.needs - m.pot) * took) / grew / HOUR
  if (left > 24) return null
  const hours = (n: number) => (n === 1 ? 'hour' : `${n} hours`)
  const n = Math.round(left)
  return { left: left < 0.75 ? 'less than an hour' : `about ${n === 1 ? 'an hour' : hours(n)}`, over: `the last ${hours(Math.round(took / HOUR))}` }
}

/** What the pot must hold before it pays, while it doesn't yet. Null once it does. */
export function stillNeeds(m: Pot): number | null {
  const f = potFill(m)
  return f && !f.full ? f.needs : null
}
