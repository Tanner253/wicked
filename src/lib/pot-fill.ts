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

/** What the pot must hold before it pays, while it doesn't yet. Null once it does. */
export function stillNeeds(m: Pot): number | null {
  const f = potFill(m)
  return f && !f.full ? f.needs : null
}
