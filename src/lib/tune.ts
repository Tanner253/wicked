import type { MarketView } from '@/data/view'
import type { PhaseId } from '@/game/types'

/** What the site's band makes of the market: which of the game's tunes it plays, and how hard. */
export interface Tune {
  phase: PhaseId
  /** 0 to 1: how near the end of the round is. Nothing until the last minute. */
  near: number
  /** 0 to 1: more trades, faster. */
  fast: number
  /** The same for somebody who reads it. */
  word: string
}

const MINUTE = 60_000
/** The price is held against what it was this long ago. */
const BACK = 30 * MINUTE
/** Without a trade for this long, nobody is about. */
const QUIET = 10 * MINUTE
/** A payout is celebrated until this long into the next round. */
const PARTY = 3 * MINUTE
/** This many trades in five minutes is as busy as it gets. */
const BUSY = 25

type Heard = Pick<MarketView, 'now' | 'price' | 'prices' | 'round' | 'msLeft' | 'results'> & { rules: { roundMinutes: number }; trades: readonly { at: number }[] }

export function tuneOf(m: Heard): Tune {
  const near = m.msLeft <= MINUTE ? 0.35 + 0.65 * (1 - Math.max(0, m.msLeft) / MINUTE) : 0
  const fast = Math.min(1, m.trades.filter(t => t.at > m.now - 5 * MINUTE).length / BUSY)
  return { ...mood(m), near, fast }
}

/** What to call it: the last minute comes before anything the price does. */
export const saying = (t: Tune): string => (t.near ? 'The round is about to end' : t.word)

function mood(m: Heard): Pick<Tune, 'phase' | 'word'> {
  const [last] = m.results
  if (last?.round === m.round - 1 && last.winners.length > 0 && m.rules.roundMinutes * MINUTE - m.msLeft < PARTY) return { phase: 'euphoria', word: 'Holders just got paid' }
  if (!m.trades.some(t => t.at > m.now - QUIET)) return { phase: 'night', word: 'Nobody is trading right now' }
  const then = (m.prices.findLast(p => p.at <= m.now - BACK) ?? m.prices[0])?.price ?? m.price
  const moved = then > 0 ? (m.price / then - 1) * 100 : 0
  if (moved >= 5) return { phase: 'bull', word: 'The price is climbing' }
  if (moved <= -12) return { phase: 'crash', word: 'The price is falling fast' }
  if (moved <= -3) return { phase: 'bear', word: 'The price is slipping' }
  if (Math.abs(moved) < 1) return { phase: 'crab', word: 'The price is going sideways' }
  return { phase: 'open', word: 'The price is holding' }
}
