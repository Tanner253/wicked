import type { MarketView } from '@/data/view'

type Pot = Pick<MarketView, 'pot' | 'minPot' | 'rules' | 'results'>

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
  const paid = m.results.findIndex(r => r.winners.length > 0)
  const rolled = paid < 0 ? m.results.length : paid
  return { needs, share: Math.min(1, Math.max(0, m.pot / needs)), full: m.pot >= needs, rolled, orMore: paid < 0 && (m.results.at(-1)?.round ?? 1) > 1 }
}

/** What the pot must hold before it pays, while it doesn't yet. Null once it does. */
export function stillNeeds(m: Pot): number | null {
  const f = potFill(m)
  return f && !f.full ? f.needs : null
}
