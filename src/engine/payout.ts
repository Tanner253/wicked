import { DEFAULT_RULES, type Rules } from './rules'

export interface PotSplit {
  /** SOL taken from the pot this round. */
  payout: number
  platform: number
  burn: number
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

/**
 * Splits the pot for one round. With fewer winners than places, the unclaimed
 * shares stay in the pot rather than inflating someone else's.
 *
 * With `losses` (each winner's counted loss in SOL, by place), no winner is
 * paid more than its loss: the pot refunds losses, it never pays a profit, so
 * a wallet that faked a deep loss can't take more than it put at risk. What a
 * cap holds back stays in the pot, and the platform and burn shares shrink in
 * step with what winners actually get. When no cap binds, the split is
 * exactly the one without `losses`.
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
  const winnersPct = 100 - rules.platformPct - rules.burnPct
  const platform = (toWinners * rules.platformPct) / winnersPct
  const burn = (toWinners * rules.burnPct) / winnersPct
  const payout = toWinners + platform + burn
  return { payout, platform, burn, winners, carry: pot - payout }
}

function fullSplit(pot: number, winnerCount: number, rules: Rules): PotSplit {
  if (!(pot > 0) || winnerCount <= 0) {
    return { payout: 0, platform: 0, burn: 0, winners: [], carry: Math.max(0, pot) }
  }
  const places = Math.min(winnerCount, rules.shares.length)
  const gross = pot * (rules.payoutPct / 100)
  const forWinners = gross * (1 - (rules.platformPct + rules.burnPct) / 100)
  const claimedShare = rules.shares.slice(0, places).reduce((s, x) => s + x, 0)
  const payout = gross * claimedShare
  return {
    payout,
    platform: payout * (rules.platformPct / 100),
    burn: payout * (rules.burnPct / 100),
    winners: rules.shares.slice(0, places).map(s => forWinners * s),
    carry: pot - payout,
  }
}
