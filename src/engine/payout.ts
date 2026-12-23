import { DEFAULT_RULES, type Rules } from './rules'

export interface PotSplit {
  /** SOL taken from the pot this round. */
  payout: number
  /** SOL of it that buys $WICK and burns it. */
  burn: number
  /** SOL of it that goes to the platform. */
  platform: number
  /** SOL value going to each winner, by place. */
  winners: number[]
  /** SOL left in the pot for next round: the reserve plus any unclaimed places. */
  carry: number
}

/**
 * The least SOL a wallet that has none can be sent: Solana refuses to leave an
 * account below it, and one refused transfer fails the whole payout.
 */
export const RENT_EXEMPT_SOL = 0.00089088

/** True when a pot can't be paid out: it is under the minimum, or someone's share is too small to send. */
export const tooSmall = (pot: number, shares: readonly number[], minPot: number) => pot < minPot || shares.some(s => s < RENT_EXEMPT_SOL)

/** The smallest pot a round pays from when every place is filled: what its rules ask for, or what makes the last place big enough to send. Under it the whole pot carries over. */
export const smallestPot = (rules: Rules, minPot: number) =>
  Math.max(minPot, rules.minPotSol, RENT_EXEMPT_SOL / (Math.min(...rules.shares) * (rules.payoutPct / 100) * (1 - (rules.burnPct + rules.platformPct) / 100)))

/**
 * Splits creator fees the moment they arrive: the fee burn comes off first,
 * whether or not a round ever pays anyone, and only the rest is the pot's.
 */
export function splitFees(sol: number, rules: Pick<Rules, 'feeBurnPct'>): { pot: number; burn: number } {
  const fees = Math.max(0, sol)
  const burn = fees * (rules.feeBurnPct / 100)
  return { pot: fees - burn, burn }
}

/**
 * Splits the pot for one round. With fewer winners than places, the unclaimed
 * shares stay in the pot rather than inflating someone else's.
 *
 * With `losses` (each winner's counted loss in SOL, by place), no winner is
 * paid more than its loss: the pot refunds losses, it never pays a profit, so
 * a wallet that faked a deep loss can't take more than it put at risk. What a
 * cap holds back stays in the pot, and the burn and platform shares shrink in step
 * with what winners actually get. When no cap binds, the split is exactly the one
 * without `losses`.
 */
export function splitPot(pot: number, winnerCount: number, rules: Rules = DEFAULT_RULES, losses?: readonly number[]): PotSplit {
  const full = fullSplit(pot, winnerCount, rules)
  if (!losses) return full
  const winners = full.winners.map((w, i) => {
    const loss = losses[i]
    return Number.isFinite(loss) ? Math.min(w, Math.max(0, loss)) : w
  })
  if (winners.every((w, i) => w === full.winners[i])) return full
  const toWinners = winners.reduce((s, x) => s + x, 0)
  const winnersPct = 100 - rules.burnPct - rules.platformPct
  const burn = (toWinners * rules.burnPct) / winnersPct
  const platform = (toWinners * rules.platformPct) / winnersPct
  const payout = toWinners + burn + platform
  return { payout, burn, platform, winners, carry: pot - payout }
}

function fullSplit(pot: number, winnerCount: number, rules: Rules): PotSplit {
  if (!(pot > 0) || winnerCount <= 0) {
    return { payout: 0, burn: 0, platform: 0, winners: [], carry: Math.max(0, pot) }
  }
  const places = Math.min(winnerCount, rules.shares.length)
  const gross = pot * (rules.payoutPct / 100)
  const forWinners = gross * (1 - (rules.burnPct + rules.platformPct) / 100)
  const claimedShare = rules.shares.slice(0, places).reduce((s, x) => s + x, 0)
  const payout = gross * claimedShare
  return {
    payout,
    burn: payout * (rules.burnPct / 100),
    platform: payout * (rules.platformPct / 100),
    winners: rules.shares.slice(0, places).map(s => forWinners * s),
    carry: pot - payout,
  }
}
